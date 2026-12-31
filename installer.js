// One file that installs the Toolkit and its automatic updates: the person downloads it, opens it, done.
// The file holds a short-lived link to the latest release. It installs only if the release carries the admin's signature
// (public key below, the same as updater/release_pub.pem), then starts the installer that is inside the release.
const PEM = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEApz+MvAza+47S+57iuu9V
H977nPPJCDv30CsjGJ8aGqf76eZYFLU2UjC3ORo0eHUh4jVtleta16XupM00+Y+s
FNTzb3W6I9dNH43/Qqe3I2gT0zSbMjVvXxFee2jzyrJl1pr0toHbjSgzZg9fUJOi
gmyi7q6LzNcx2SxgZ5pKKO5TBIgCeHyq9sIboq2wXsRXc62ssmUz5ZdHn2U7DkLh
/xQv8xk0sibSTguHDkIC1AMrcDFP15OJwDIrQ43Cl7QDe/Ga0gJs0m3JPCBagNSL
QNj2zSY0uvZYpi3ISNqUKwJQHLWGUh+PeNft/5WZwyCdn5sicJh2fo3UawVkG5ls
Ka1QHN8G0wwS8ozj44oijV4j7h4Sc6PmVftFQsoWMGDRkMIderqPoDdu4P3bkBbm
Y90FLyIvNGeAIZc5enAzWbs0Evo06F6O7gsAzoUmd7RY2ogkiS8RBBMSa+a8Qw7z
DIKmPZtUe0W2b6ACbEPYA0aepnpoFUcrnk7dApo3RUXdAgMBAAE=
-----END PUBLIC KEY-----`;
const RSA_XML = '<RSAKeyValue><Modulus>pz+MvAza+47S+57iuu9VH977nPPJCDv30CsjGJ8aGqf76eZYFLU2UjC3ORo0eHUh4jVtleta16XupM00+Y+sFNTzb3W6I9dNH43/Qqe3I2gT0zSbMjVvXxFee2jzyrJl1pr0toHbjSgzZg9fUJOigmyi7q6LzNcx2SxgZ5pKKO5TBIgCeHyq9sIboq2wXsRXc62ssmUz5ZdHn2U7DkLh/xQv8xk0sibSTguHDkIC1AMrcDFP15OJwDIrQ43Cl7QDe/Ga0gJs0m3JPCBagNSLQNj2zSY0uvZYpi3ISNqUKwJQHLWGUh+PeNft/5WZwyCdn5sicJh2fo3UawVkG5lsKa1QHN8G0wwS8ozj44oijV4j7h4Sc6PmVftFQsoWMGDRkMIderqPoDdu4P3bkBbmY90FLyIvNGeAIZc5enAzWbs0Evo06F6O7gsAzoUmd7RY2ogkiS8RBBMSa+a8Qw7zDIKmPZtUe0W2b6ACbEPYA0aepnpoFUcrnk7dApo3RUXd</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>';
export const LINK_SECONDS = 3600;

function check(r, url) {     // the values go into a script, so only the expected characters are allowed
  if (!r || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(r.version || '')) throw new Error('نسخه‌ای پیدا نشد');
  if (!/^[0-9a-f]{64}$/.test(r.sha256 || '') || !/^[A-Za-z0-9+/=]{100,2000}$/.test(r.sig || '')) throw new Error('این نسخه هنوز امضای ادمین ندارد');
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/sign\/releases\/[A-Za-z0-9._\-/]+\?token=[A-Za-z0-9._\-]+$/.test(url || '')) throw new Error('لینک دانلود درست نیست');
}

export function windowsFile(r, url) {
  check(r, url);
  const ps = `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
$d = Join-Path $env:TEMP ('mt-install-' + [guid]::NewGuid().ToString('N'))
try {
  Write-Host 'Marketer Toolkit ${r.version} ...'
  New-Item -ItemType Directory -Path $d | Out-Null
  $zip = Join-Path $d 't.zip'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  try { (New-Object Net.WebClient).DownloadFile('${url}', $zip) } catch { throw 'دانلود نشد. اینترنت یا VPN را چک کن؛ اگر بیشتر از یک ساعت از گرفتن این فایل گذشته، دوباره آن را از پورتال بگیر.' }
  $sha = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
  $rsa = New-Object Security.Cryptography.RSACryptoServiceProvider; $rsa.FromXmlString('${RSA_XML}')
  $payload = [Text.Encoding]::UTF8.GetBytes("marketers-toolkit\`n${r.version}\`n$sha\`n")
  if ($sha -cne '${r.sha256}' -or -not $rsa.VerifyData($payload, 'SHA256', [Convert]::FromBase64String('${r.sig}'))) { throw 'فایل با امضای ادمین نمی‌خواند و برای امنیت نصب نشد.' }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $d)
  & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $d 'MarketersToolkit\\updater\\install-windows.ps1')
} catch {
  [Windows.Forms.MessageBox]::Show('نصب نشد: ' + $_.Exception.Message, "Marketer's Toolkit", 'OK', 'Error', 'Button1', 'RtlReading, RightAlign') | Out-Null
} finally { Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue }
`;
  const cmd = `@echo off
set "MT_SELF=%~f0"
set "MT_PS=%TEMP%\\mt-install-%RANDOM%%RANDOM%.ps1"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MT_SELF,[Text.Encoding]::UTF8); $i=$t.LastIndexOf('#MT'+'BODY#'); [IO.File]::WriteAllText($env:MT_PS,$t.Substring($i+8),(New-Object Text.UTF8Encoding $true))"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%MT_PS%"
del "%MT_PS%" >nul 2>nul
exit /b
#MTBODY#
${ps}`;
  return { name: `Toolkit-Install-${r.version}.cmd`, text: cmd.replace(/\r?\n/g, '\r\n') };
}

export function macFile(r, url) {
  check(r, url);
  const text = `#!/bin/bash
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
curl --proto '=https' -fsSL -o "$D/t.zip" '${url}' || { echo "دانلود نشد. اینترنت یا VPN را چک کن؛ اگر بیشتر از یک ساعت از گرفتن این فایل گذشته، دوباره آن را از پورتال بگیر."; exit 1; }
SHA=$(shasum -a 256 "$D/t.zip" | cut -d' ' -f1)
cat > "$D/k.pem" <<'K'
${PEM}
K
printf '%s' '${r.sig}' | openssl base64 -d -A > "$D/sig"
printf 'marketers-toolkit\\n${r.version}\\n%s\\n' "$SHA" > "$D/p"
[ "$SHA" = '${r.sha256}' ] && openssl dgst -sha256 -verify "$D/k.pem" -signature "$D/sig" "$D/p" >/dev/null 2>&1 || { echo "فایل با امضای ادمین نمی‌خواند و برای امنیت نصب نشد."; exit 1; }
unzip -q "$D/t.zip" -d "$D"
bash "$D/MarketersToolkit/updater/install-mac.sh"
`;
  const name = `toolkit-install-${r.version}-${Math.floor(1000 + Math.random() * 9000)}.sh`;   // a fresh name, so "name (1).sh" never happens
  return { name, text, command: `bash ~/Downloads/${name}` };
}

export const isWindows = () => /Windows/.test(navigator.userAgent);
// fetch the latest release, build the file for this computer and save it to Downloads
export async function saveInstaller(sb) {
  const r = await sb.latestRelease(); if (!r) throw new Error('نسخه‌ای پیدا نشد');
  const url = await sb.signedUrl('releases', r.file_path, LINK_SECONDS);
  const f = isWindows() ? windowsFile(r, url) : macFile(r, url);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f.text], { type: 'application/octet-stream' })); a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  if (f.command) { try { await navigator.clipboard.writeText(f.command); } catch (e) { /* shown on the page too */ } }
  return f;
}
