// Authenticode signing for Windows release builds, with the maintainer's certificate.
// Nothing is signed unless a certificate is configured:
//
//   VITRE_SIGN_PFX         path to a .pfx file, with VITRE_SIGN_PASSWORD if it has one
//   VITRE_SIGN_THUMBPRINT  or the SHA-1 thumbprint of a certificate in the Windows store,
//                          such as one on a hardware token
//   VITRE_SIGN_TIMESTAMP   RFC 3161 timestamp server, default DigiCert's; "none" for tests
//   VITRE_SIGNTOOL         signtool.exe, default the newest one mach bootstrap installed
//
// The build signs Vitre's own programs and libraries before packaging, the setup program
// before the installer is made, and the installer itself. Files Microsoft already signed
// (the C runtime) keep their signature.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

export const DEFAULT_TIMESTAMP = 'http://timestamp.digicert.com';
const DESCRIPTION = ['/d', 'Vitre', '/du', 'https://github.com/Zarrar09/Vitre'];

// The newest x64 signtool.exe in a Windows SDK folder, or null.
export function findSigntool(kits = join(homedir(), '.mozbuild', 'vs', 'Windows Kits', '10', 'bin')) {
  if (!existsSync(kits)) return null;
  const versions = readdirSync(kits).filter(v => /^\d+(\.\d+)+$/.test(v))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const v of versions) {
    const tool = join(kits, v, 'x64', 'signtool.exe');
    if (existsSync(tool)) return tool;
  }
  return null;
}

// The signing setup from the environment, or null when no certificate is configured.
export function signingConfig(env = process.env, { find = findSigntool } = {}) {
  const pfx = env.VITRE_SIGN_PFX;
  const thumbprint = env.VITRE_SIGN_THUMBPRINT?.replace(/\s/g, '');
  if (!pfx && !thumbprint) return null;
  if (pfx && thumbprint) throw new Error('Set VITRE_SIGN_PFX or VITRE_SIGN_THUMBPRINT, not both.');
  if (thumbprint && !/^[0-9a-f]{40}$/i.test(thumbprint)) throw new Error('VITRE_SIGN_THUMBPRINT must be 40 hexadecimal characters.');
  if (pfx && !existsSync(pfx)) throw new Error(`VITRE_SIGN_PFX points to a missing file: ${pfx}`);
  const signtool = env.VITRE_SIGNTOOL || find();
  if (!signtool) throw new Error('signtool.exe not found. Run the bootstrap step or set VITRE_SIGNTOOL.');
  const timestamp = env.VITRE_SIGN_TIMESTAMP === 'none' ? null : env.VITRE_SIGN_TIMESTAMP || DEFAULT_TIMESTAMP;
  const key = pfx ? ['/f', pfx, ...(env.VITRE_SIGN_PASSWORD ? ['/p', env.VITRE_SIGN_PASSWORD] : [])] : ['/sha1', thumbprint];
  return { signtool, key, timestamp };
}

export function signArgs(config, files) {
  const stamp = config.timestamp ? ['/tr', config.timestamp, '/td', 'sha256'] : [];
  return ['sign', '/fd', 'sha256', ...stamp, ...config.key, ...DESCRIPTION, ...files];
}

// The Windows signature status of each file: Valid, NotSigned, HashMismatch and so on.
export function signatureStatus(files) {
  if (!files.length) return {};
  const list = files.map(f => `'${f.replaceAll("'", "''")}'`).join(',');
  const script = `@(${list}) | ForEach-Object { '{0}|{1}' -f (Get-AuthenticodeSignature -LiteralPath $_).Status, $_ }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`Could not read signatures:\n${r.stderr}`);
  return Object.fromEntries(r.stdout.trim().split(/\r?\n/).filter(Boolean).map(line => {
    const at = line.indexOf('|');
    return [line.slice(at + 1), line.slice(0, at)];
  }));
}

// Programs and libraries under dir without a signature Windows trusts. Microsoft's own
// files are left alone; anything signed with another certificate, such as a test one, is
// signed again.
export function binariesToSign(dir, status = signatureStatus) {
  const files = readdirSync(dir, { recursive: true }).filter(f => /\.(exe|dll)$/i.test(f)).map(f => join(dir, f));
  const found = status(files);
  return files.filter(f => found[f] !== 'Valid');
}

// Signs the files, a batch at a time so the command line stays short, then checks that
// every one now has a valid signature (or, with a test certificate, any signature).
export function sign(files, config, { log = console.log } = {}) {
  for (let i = 0; i < files.length; i += 20) {
    const batch = files.slice(i, i + 20);
    const r = spawnSync(config.signtool, signArgs(config, batch), { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`signtool failed:\n${r.stdout}${r.stderr}`);
  }
  const found = signatureStatus(files);
  const bad = files.filter(f => found[f] === 'NotSigned' || found[f] === 'HashMismatch');
  if (bad.length) throw new Error(`Still not signed: ${bad.join(', ')}`);
  log(`signed ${files.length} file(s)`);
}
