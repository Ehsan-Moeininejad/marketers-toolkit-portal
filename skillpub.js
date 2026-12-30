// Skill developers publish their own skills; everyone downloads one pack with the latest live versions.
// Works in the extension and the portal: pass the page's sb module (select/insert/rpc/signedUrl/latestRelease).
import { unzip, zip } from './zip.js';

const TEXT = /\.(md|py|js|json|txt|tsv|csv|html|css|yml|yaml|svg)$|(^|\/)VERSION$/i;
const BIN = /\.(woff2|png)$/i;
const ROOT = 'marketers-toolkit/';
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// A developer's zip/.skill -> {relative path: {t}|{b}} for one skill. Accepts the skill folder at the root,
// inside marketers-toolkit/tools/<skill>/, or a saved Claude skill (SKILL.md becomes GUIDE.md).
export async function readSkillZip(fileOrBuf, skill) {
  const all = await unzip(fileOrBuf instanceof ArrayBuffer ? fileOrBuf : await fileOrBuf.arrayBuffer());
  let names = Object.keys(all).filter((n) => !/(^|\/)(\.|__MACOSX|__pycache__)/.test(n));
  const inPack = names.filter((n) => n.includes(`tools/${skill}/`));
  let strip;
  if (inPack.length) { strip = inPack[0].slice(0, inPack[0].indexOf(`tools/${skill}/`) + `tools/${skill}/`.length); names = inPack; }
  else {
    const guide = names.find((n) => /(^|\/)(GUIDE|SKILL)\.md$/.test(n) && n.split('/').length <= 2);
    if (!guide) throw new Error('GUIDE.md یا SKILL.md در فایل نیست');
    strip = guide.includes('/') ? guide.slice(0, guide.lastIndexOf('/') + 1) : '';
    names = names.filter((n) => n.startsWith(strip));
  }
  const files = {};
  for (const n of names) {
    let rel = n.slice(strip.length); if (!rel) continue;
    if (rel === 'SKILL.md') { if (names.some((x) => x.slice(strip.length) === 'GUIDE.md')) continue; rel = 'GUIDE.md'; }
    else if (/(^|\/)SKILL\.md$/.test(rel)) continue;
    if (TEXT.test(rel)) files[rel] = { t: new TextDecoder().decode(all[n]) };
    else if (BIN.test(rel)) files[rel] = { b: b64(all[n]) };
    else throw new Error('نوع فایل مجاز نیست: ' + rel);
  }
  if (!files['GUIDE.md']) throw new Error('GUIDE.md لازم است');
  return files;
}

export function checkFiles(files) { // the same rules the database enforces, to fail early with a clear message
  let total = 0;
  for (const [k, v] of Object.entries(files)) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9_./ -]*$/.test(k) || k.includes('..')) throw new Error('مسیر نامعتبر: ' + k);
    total += (v.t || v.b || '').length;
    if (v.t && /(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)/.test(v.t)) throw new Error('در ' + k + ' چیزی شبیه کلید یا توکن هست؛ حذفش کن');
  }
  if (total > 4000000) throw new Error('اسکیل خیلی بزرگ است');
  return total;
}

export async function publish(sb, skill, version, notes, files) {
  checkFiles(files);
  return sb.insert('skill_releases', { skill, version, notes, files });
}

export const live = (sb) => sb.rpc('skill_live_list');
export const rollback = (sb, skill) => sb.rpc('rollback_skill', { p_skill: skill });

// The pack everyone installs: the base pack of the latest toolkit release + every live developer version.
export async function buildPack(sb) {
  const r = await sb.latestRelease();
  if (!r || !r.skills_path) throw new Error('پکیج پایه پیدا نشد');
  const url = await sb.signedUrl('releases', r.skills_path, 300);
  const base = await unzip(await (await fetch(url)).arrayBuffer());
  const rows = await sb.select('skill_releases', 'select=skill,version,files,created_at&status=eq.live&order=skill');
  const out = {};
  for (const [n, d] of Object.entries(base)) if (!rows.some((x) => n.startsWith(`${ROOT}tools/${x.skill}/`))) out[n] = d;
  for (const x of rows) for (const [rel, v] of Object.entries(x.files)) out[`${ROOT}tools/${x.skill}/${rel}`] = v.t !== undefined ? v.t : unb64(v.b);
  const label = r.version + (rows.length ? '+' + rows.map((x) => `${x.skill}@${x.version}`).join(',') : '');
  out[`${ROOT}VERSIONS.md`] = `# نسخه‌ها\n\nپکیج پایه: ${r.version}\n\n` + rows.map((x) => `- ${x.skill}: ${x.version} (${String(x.created_at).slice(0, 10)})`).join('\n') + '\n';
  return { blob: zip(out), name: `marketers-toolkit-skills-${r.version}${rows.length ? '-plus' + rows.length : ''}.skill`, label };
}

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
