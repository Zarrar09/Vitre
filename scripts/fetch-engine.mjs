// Downloads the pinned Firefox ESR source, verifies its SHA-256 and extracts it to engine/src.
// Running it again is a no op once engine/src holds the pinned version.
//
//   npm run engine:fetch            fetch and extract
//   npm run engine:fetch -- --force re-extract even if engine/src is current
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, basename, relative } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { CACHE, ENGINE, SRC, readPin, verifyFile, sha256File } from './engine-lib.mjs';

const pin = readPin();
const force = process.argv.includes('--force');
const marker = join(SRC, '.vitre-engine');

if (!force && existsSync(marker) && readFileSync(marker, 'utf8').trim() === pin.version) {
  console.log(`engine/src already holds Firefox ${pin.version}`);
  process.exit(0);
}

mkdirSync(CACHE, { recursive: true });
const archive = join(CACHE, basename(new URL(pin.source).pathname));

if (!existsSync(archive) || (await sha256File(archive)) !== pin.sha256) {
  console.log(`Downloading ${pin.source}`);
  const res = await fetch(pin.source);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0, lastPct = -1;
  const body = Readable.fromWeb(res.body);
  body.on('data', d => {
    got += d.length;
    const pct = total ? Math.floor((got / total) * 100) : -1;
    if (pct !== lastPct && pct % 5 === 0) { lastPct = pct; process.stdout.write(`\r  ${pct}% of ${(total / 1e6).toFixed(0)} MB`); }
  });
  await pipeline(body, createWriteStream(archive + '.part'));
  renameSync(archive + '.part', archive);
  process.stdout.write('\n');
}

await verifyFile(archive, pin.sha256);
console.log('Checksum verified');

const staging = SRC + '.extracting';
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
console.log('Extracting, this takes a few minutes');
// Relative paths: GNU tar, which Git for Windows puts first on the path, reads C:\... as a
// remote host. Both archive and staging folder sit under engine/.
const tar = spawnSync('tar', ['-xf', relative(ENGINE, archive), '-C', relative(ENGINE, staging), '--strip-components=1'], { cwd: ENGINE, stdio: 'inherit' });
if (tar.status !== 0) throw new Error('tar failed');
rmSync(SRC, { recursive: true, force: true });
renameSync(staging, SRC);
writeFileSync(marker, pin.version + '\n');
console.log(`Firefox ${pin.version} source is in engine/src`);
