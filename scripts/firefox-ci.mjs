// Shared helpers for scripts/fetch-firefox.mjs and scripts/firefox-smoke.mjs. Nothing here
// starts Firefox or touches the network, so all of it can be unit tested.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// The en-US build of a release for a platform, as it is named in the release's SHA256SUMS.
export function releaseFile(version, platform = process.platform, arch = process.arch) {
  const dirs = {
    win32: { x64: 'win64', arm64: 'win64-aarch64' },
    linux: { x64: 'linux-x86_64', arm64: 'linux-aarch64' },
    darwin: { x64: 'mac', arm64: 'mac' },
  };
  const dir = dirs[platform]?.[arch];
  if (!dir) throw new Error(`There is no Firefox build for ${platform} ${arch}`);
  if (platform === 'win32') return { path: `${dir}/en-US/Firefox Setup ${version}.exe`, kind: 'exe' };
  if (platform === 'darwin') return { path: `${dir}/en-US/Firefox ${version}.dmg`, kind: 'dmg' };
  return { path: `${dir}/en-US/firefox-${version}.tar.xz`, kind: 'tar' };
}

// The folder to pass as --firefox once a build of this kind is unpacked into dir.
export function firefoxFolder(dir, kind) {
  const sub = { exe: ['core'], tar: ['firefox'], dmg: ['Firefox.app', 'Contents', 'Resources'] }[kind];
  if (!sub) throw new Error(`Unknown build kind ${kind}`);
  return join(dir, ...sub);
}

// The SHA-256 of one file in a SHA256SUMS listing ("<hash>  <path>" per line), or null
// when the file is not listed. Paths may contain spaces.
export function checksumFor(sums, file) {
  let found = null;
  for (const line of sums.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64}) [ *]?(.+)$/.exec(line);
    if (!m || m[2] !== file) continue;
    const hash = m[1].toLowerCase();
    if (found && found !== hash) throw new Error(`${file} is listed twice with different checksums`);
    found = hash;
  }
  return found;
}

function parse(argv, options) {
  try {
    return parseArgs({ args: argv, options, strict: true, allowPositionals: false }).values;
  } catch (e) {
    throw new Error(e.message);
  }
}

// Options for firefox-smoke.mjs. Throws with a usable message on bad input.
export function smokeOptions(argv, env = {}) {
  const v = parse(argv, {
    firefox: { type: 'string' },
    headless: { type: 'boolean', default: false },
    built: { type: 'boolean', default: false },
    shots: { type: 'string' },
    port: { type: 'string', default: '2829' },
    timeout: { type: 'string', default: '300' },
    part: { type: 'string', default: '1/1' },
    only: { type: 'string', default: '' },
  });
  const firefox = v.firefox ?? env.VITRE_FIREFOX;
  if (!firefox) throw new Error('Pass --firefox <Firefox ESR folder> or set VITRE_FIREFOX.');
  const port = Number(v.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`--port must be a number from 1024 to 65535, not ${v.port}`);
  const timeout = Number(v.timeout);
  if (!(timeout > 0)) throw new Error(`--timeout must be a number of seconds, not ${v.timeout}`);
  const [part, parts] = (/^([1-9]\d?)\/([1-9]\d?)$/.exec(v.part) ?? []).slice(1).map(Number);
  if (!(part <= parts)) throw new Error(`--part must be like 2/4, not ${v.part}`);
  return { firefox: resolve(firefox), headless: v.headless, built: v.built, shots: v.shots ? resolve(v.shots) : null, port, timeout, part, parts, only: v.only.toLowerCase().split('|').filter(Boolean) };
}

// Options for fetch-firefox.mjs.
export function fetchOptions(argv, root) {
  const v = parse(argv, {
    dest: { type: 'string' },
    force: { type: 'boolean', default: false },
  });
  return { dest: resolve(v.dest ?? join(root, '.firefox', 'esr')), force: v.force };
}

// Browser console entries that came from Vitre: errors (not warnings) whose source, text or
// stack points into the Vitre UI (chrome://vitre/ under the dev loader, and
// chrome://browser/content/vitre/ in a Vitre build), and anything the dev loader reported.
// Entries are { error, source, message, stack } as firefox-smoke.mjs collects them.
export function vitreErrors(entries) {
  const ours = s => typeof s === 'string' && (s.includes('chrome://vitre/') || s.includes('chrome://browser/content/vitre/') || s.includes('Vitre dev loader'));
  return entries.filter(e => e.error && (ours(e.source) || ours(e.message) || ours(e.stack)));
}
