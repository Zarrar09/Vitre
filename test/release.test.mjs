import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseVersion } from '../src/core/updates.mjs';
import { builtVersion, tagOf, releaseNames, sha256sums, buildOutputs, publishArgs, hashFile } from '../scripts/release.mjs';

test('the version comes from the build, and the tag from it and the engine', () => {
  assert.equal(builtVersion('pref("a", 1);\npref("vitre.version", "1.10");\n'), '1.10');
  for (const none of ['', 'pref("vitre.version", "153.9.0");', 'pref("vitre.version", "1.09a");']) assert.throws(() => builtVersion(none), /Not a release version/, none);
  assert.deepEqual([['1.09', '153.9.0'], ['1.10', '153.9.0'], ['2.0', '153.10.0']].map(pair => tagOf(...pair)), ['v153.9.0-9', 'v153.9.0-10', 'v153.10.0-100']);
});

test('what this is a version of says a real one', () => {
  assert.ok(parseVersion(builtVersion(readFileSync(new URL('../engine/prefs/vitre.js', import.meta.url), 'utf8'))));
});

test('release files have stable names and sha256sum checksums', async () => {
  assert.deepEqual(releaseNames('1.09'), { installer: 'Vitre-setup.exe', zip: 'Vitre-1.09-win64.zip', linux: 'Vitre-linux-x64.tar.xz', deb: 'Vitre-linux-x64.deb' });
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes(`/releases/latest/download/${releaseNames('1.0').installer}`), 'the README leads to the newest installer');
  assert.equal(sha256sums([{ name: 'a.zip', hash: 'ab' }, { name: 'b.exe', hash: 'cd' }]), 'ab  a.zip\ncd  b.exe\n');
  const dir = mkdtempSync(join(tmpdir(), 'vitre-rel-'));
  writeFileSync(join(dir, 'abc'), 'abc');
  assert.equal(await hashFile(join(dir, 'abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('the build outputs are found for this engine version only', () => {
  const dist = mkdtempSync(join(tmpdir(), 'vitre-dist-'));
  mkdirSync(join(dist, 'install', 'sea'), { recursive: true });
  writeFileSync(join(dist, 'vitre-153.9.0.en-US.win64.zip'), '');
  writeFileSync(join(dist, 'vitre-153.8.0.en-US.win64.zip'), '');
  writeFileSync(join(dist, 'install', 'sea', 'vitre-153.9.0.en-US.win64.installer.exe'), '');
  assert.throws(() => buildOutputs(dist, '153.9.0'), /one vitre-153.9.0 installer/);
  writeFileSync(join(dist, 'install', 'vitre-153.9.0.en-US.win64.setup.exe'), '');
  assert.deepEqual(buildOutputs(dist, '153.9.0'), {
    zip: join(dist, 'vitre-153.9.0.en-US.win64.zip'),
    installer: join(dist, 'install', 'vitre-153.9.0.en-US.win64.setup.exe'),
  });
  assert.throws(() => buildOutputs(dist, '154.0'), /one vitre-154.0 zip/);
});

test('publishing opens a draft for the tag at the given commit', () => {
  assert.deepEqual(publishArgs('1.09', 'v153.9.0-9', ['a', 'b'], 'notes.md', 'abc123'),
    ['release', 'create', 'v153.9.0-9', 'a', 'b', '--draft', '--title', 'Vitre 1.09', '--notes-file', 'notes.md', '--target', 'abc123']);
});
