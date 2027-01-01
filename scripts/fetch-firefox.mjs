// Downloads the pinned Firefox ESR build for this platform, checks it against Mozilla's
// SHA256SUMS and unpacks it without installing anything. CI uses it for the smoke test.
//
//   node scripts/fetch-firefox.mjs [--dest <dir>] [--force]
//
// The download goes to <dest>/download and the build to <dest>/extract; dest defaults to
// .firefox/esr. The Firefox folder to pass as --firefox is printed on stdout, progress goes to
// stderr. Windows: the installer is only unpacked with /ExtractDir. Linux: the tarball is
// extracted. macOS: the app is copied out of the disk image.
// A later run reuses a download that still matches the checksum and a build of the same
// version that this script unpacked. It will not replace files it did not put there
// unless --force is given.
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { ROOT, readPin, sha256File } from './engine-lib.mjs';
import { firefoxBinary } from './dev-profile.mjs';
import { releaseFile, firefoxFolder, checksumFor, fetchOptions } from './firefox-ci.mjs';

const log = (...a) => console.error(...a);

let opts;
try {
  opts = fetchOptions(process.argv.slice(2), ROOT);
} catch (e) {
  log(e.message);
  process.exit(2);
}

async function download(url, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(to + '.part'));
      renameSync(to + '.part', to);
      return;
    } catch (e) {
      rmSync(to + '.part', { force: true });
      if (attempt >= 3) throw e;
      log(`  ${e.message}, trying again`);
      await new Promise(r => setTimeout(r, 3000 * attempt));
    }
  }
}

// Runs a tool with its output on stderr, so stdout only carries the folder.
function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 2, 2] });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${basename(cmd)} ${args.join(' ')} failed with exit code ${r.status}`);
}

const unpack = {
  // The full installer is a self extracting archive. /ExtractDir unpacks it and stops;
  // the browser ends up in <dir>/core. The switch cannot take a quoted path.
  exe(archive, dir) {
    if (/\s/.test(dir)) throw new Error(`The installer cannot unpack into a path with spaces: ${dir}`);
    run(archive, [`/ExtractDir=${dir}`]);
  },
  tar(archive, dir) {
    run('tar', ['-xJf', archive, '-C', dir]);
  },
  dmg(archive, dir) {
    const disk = join(dir, 'disk');
    run('hdiutil', ['attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', disk, archive]);
    try { run('cp', ['-R', join(disk, 'Firefox.app'), dir]); } finally { run('hdiutil', ['detach', '-quiet', disk]); }
  },
};

const pin = readPin();
const build = releaseFile(pin.version);
const base = new URL('.', pin.checksums);
const url = new URL(build.path.split('/').map(encodeURIComponent).join('/'), base);
const downloads = join(opts.dest, 'download');
const extract = join(opts.dest, 'extract');
mkdirSync(downloads, { recursive: true });

// The list is fetched fresh every time, so a cached download is still checked against it.
log(`Fetching ${pin.checksums}`);
const sumsFile = join(downloads, 'SHA256SUMS');
await download(pin.checksums, sumsFile);
const expected = checksumFor(readFileSync(sumsFile, 'utf8'), build.path);
if (!expected) throw new Error(`${build.path} is not listed in ${pin.checksums}`);

const archive = join(downloads, basename(build.path));
if (existsSync(archive) && (await sha256File(archive)) === expected) {
  log(`Using the download already in ${downloads}`);
} else {
  log(`Downloading ${url.href}`);
  await download(url, archive);
  log(`  ${(statSync(archive).size / 1e6).toFixed(0)} MB`);
}
// Nothing from the download runs or is unpacked before this check.
const actual = await sha256File(archive);
if (actual !== expected) {
  rmSync(archive, { force: true });
  throw new Error(`Checksum mismatch for ${basename(archive)}\n  expected ${expected}\n  actual   ${actual}`);
}
log(`Checksum verified: ${build.path}`);

const folder = firefoxFolder(extract, build.kind);
const marker = join(extract, '.vitre-firefox');
const stamp = `${pin.version} ${expected}\n`;
if (!opts.force && existsSync(marker) && readFileSync(marker, 'utf8') === stamp && firefoxBinary(folder)) {
  log(`Firefox ${pin.version} is already unpacked`);
} else {
  if (!opts.force && existsSync(extract) && readdirSync(extract).length && !existsSync(marker)) {
    throw new Error(`${extract} holds files this script did not unpack. Pass --force to replace them, or choose another --dest.`);
  }
  rmSync(extract, { recursive: true, force: true });
  mkdirSync(extract, { recursive: true });
  log(`Unpacking into ${extract}`);
  unpack[build.kind](archive, extract);
  if (!firefoxBinary(folder)) throw new Error(`No Firefox binary in ${folder} after unpacking`);
  writeFileSync(marker, stamp);
}
console.log(folder);
