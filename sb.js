// Tiny Supabase client (auth, tables, storage) with no library. Works in the extension and in the portal page.
// The session (access + refresh token of the person's own login) is kept in the browser that logged in.
import { SB_URL, SB_ANON, PORTAL_URL } from './config.js';

const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
const KEY = 'mt_session';
async function load() { if (hasChrome) return (await chrome.storage.local.get(KEY))[KEY] || null; try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
async function save(s) { if (hasChrome) return s ? chrome.storage.local.set({ [KEY]: s }) : chrome.storage.local.remove(KEY); s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); }

export const configured = () => !SB_URL.startsWith('__');

const FA = {
  'Invalid login credentials': 'ایمیل یا رمز اشتباه است.',
  'User already registered': 'با این ایمیل قبلاً ثبت‌نام شده؛ وارد شو.',
  'Email not confirmed': 'ایمیلت هنوز تأیید نشده.',
  'Password should be at least 6 characters': 'رمز باید دست‌کم ۶ کاراکتر باشد.',
  'Unable to validate email address: invalid format': 'ایمیل درست نیست.',
  'Token has expired or is invalid': 'کد درست نیست یا منقضی شده؛ یک کد تازه بگیر.',
  'New password should be different': 'رمز جدید باید با رمز قبلی فرق داشته باشد.',
};
function errText(j, status) {
  const m = (j && (j.msg || j.message || j.error_description || j.error)) || 'HTTP ' + status;
  for (const k of Object.keys(FA)) if (String(m).includes(k)) return FA[k];
  if (status === 429) return 'تعداد تلاش زیاد شد؛ چند دقیقه بعد دوباره امتحان کن.';
  return String(m);
}
async function call(path, { method = 'GET', body, token, headers = {}, raw = false } = {}) {
  const h = { apikey: SB_ANON, ...headers };
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) h['Content-Type'] = 'application/json';
  const r = await fetch(SB_URL + path, { method, headers: h, body: body === undefined ? undefined : (body instanceof Blob || body instanceof ArrayBuffer ? body : JSON.stringify(body)) });
  if (raw) return r;
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = t; }
  if (!r.ok) { const e = new Error(errText(j, r.status)); e.status = r.status; throw e; }
  return j;
}
function keep(j) { return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, user: { id: j.user.id, email: j.user.email } }; }

export async function signUp(email, password, meta) {
  const j = await call('/auth/v1/signup?redirect_to=' + encodeURIComponent(PORTAL_URL), { method: 'POST', body: { email: email.trim().toLowerCase(), password, data: meta || {} } });
  if (j && j.access_token) { const s = keep(j); await save(s); return s; }
  // email confirmation is on: no session yet
  return null;
}
export async function signIn(email, password) {
  const j = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: email.trim().toLowerCase(), password } });
  const s = keep(j); await save(s); return s;
}
export async function resetPassword(email, redirectTo) {
  await call('/auth/v1/recover' + (redirectTo ? '?redirect_to=' + encodeURIComponent(redirectTo) : ''), { method: 'POST', body: { email: email.trim().toLowerCase() } });
}
// password reset with the 6-digit code from the email (mail scanners can't use it up the way they do with links)
export async function verifyRecovery(email, code) {
  const j = await call('/auth/v1/verify', { method: 'POST', body: { type: 'recovery', email: email.trim().toLowerCase(), token: String(code).replace(/\D/g, '') } });
  if (!j || !j.access_token) throw new Error('کد درست نیست یا منقضی شده.');
  const s = keep(j); await save(s); return s;
}
export async function signOut() {
  const s = await load();
  if (s) { try { await call('/auth/v1/logout', { method: 'POST', token: s.access_token }); } catch (e) {} }
  await save(null);
}
// a valid session (refreshed when close to expiry) or null
export async function session() {
  const s = await load(); if (!s) return null;
  if (s.expires_at - Date.now() > 60e3) return s;
  try { const j = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } }); const n = keep(j); await save(n); return n; }
  catch (e) { if (e.status === 400 || e.status === 401) { await save(null); return null; } return s; }
}
export async function setSessionFromUrl(hash) {
  // password-recovery links come back as #access_token=...&refresh_token=...&type=recovery
  // the link may come back as #access_token=… or #reset#access_token=… (anything before the tokens is dropped)
  const h = String(hash || ''); const at = h.indexOf('access_token=');
  const p = new URLSearchParams(at >= 0 ? h.slice(at) : h.replace(/^#/, ''));
  if (!p.get('access_token')) return null;
  const user = await call('/auth/v1/user', { token: p.get('access_token') });
  const s = { access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_at: Date.now() + (+p.get('expires_in') || 3600) * 1000, user: { id: user.id, email: user.email } };
  await save(s); return { session: s, type: p.get('type') };
}
export async function updatePassword(password) {
  const s = await session(); if (!s) throw new Error('اول وارد شو.');
  await call('/auth/v1/user', { method: 'PUT', token: s.access_token, body: { password } });
}

// ---------- tables (PostgREST) ----------
async function tok() { const s = await session(); if (!s) { const e = new Error('ورودت منقضی شده؛ دوباره وارد شو.'); e.status = 401; throw e; } return s.access_token; }
export async function select(table, query = '') { return call(`/rest/v1/${table}?${query}`, { token: await tok() }); }
export async function insert(table, row) { return call(`/rest/v1/${table}`, { method: 'POST', token: await tok(), body: row, headers: { Prefer: 'return=representation' } }); }
export async function update(table, query, patch) { return call(`/rest/v1/${table}?${query}`, { method: 'PATCH', token: await tok(), body: patch, headers: { Prefer: 'return=representation' } }); }
export async function rpc(fn, args = {}) { return call(`/rest/v1/rpc/${fn}`, { method: 'POST', token: await tok(), body: args }); }

export async function me() {
  const s = await session(); if (!s) return null;
  const rows = await select('profiles', 'select=*&id=eq.' + s.user.id);
  return rows && rows[0] ? rows[0] : { id: s.user.id, email: s.user.email, status: 'pending' };
}
export async function touch() { try { await rpc('touch_seen'); } catch (e) {} }

// ---------- storage ----------
export async function upload(bucket, path, file) {
  return call(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', token: await tok(), body: file, headers: { 'Content-Type': file.type || 'application/zip', 'x-upsert': 'true' } });
}
export async function signedUrl(bucket, path, seconds = 600) {
  const j = await call(`/storage/v1/object/sign/${bucket}/${path}`, { method: 'POST', token: await tok(), body: { expiresIn: seconds } });
  return SB_URL + '/storage/v1' + j.signedURL;
}
export async function latestRelease() {
  const rows = await select('releases', 'select=*&order=created_at.desc&limit=1');
  return rows && rows[0] ? rows[0] : null;
}
