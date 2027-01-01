import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { releaseFile, firefoxFolder, checksumFor, smokeOptions, fetchOptions, vitreErrors } from '../scripts/firefox-ci.mjs';

const V = '153.9.0esr';

test('release files match the names in the release folder', () => {
  assert.deepEqual(releaseFile(V, 'win32', 'x64'), { path: 'win64/en-US/Firefox Setup 153.9.0esr.exe', kind: 'exe' });
  assert.deepEqual(releaseFile(V, 'win32', 'arm64'), { path: 'win64-aarch64/en-US/Firefox Setup 153.9.0esr.exe', kind: 'exe' });
  assert.deepEqual(releaseFile(V, 'linux', 'x64'), { path: 'linux-x86_64/en-US/firefox-153.9.0esr.tar.xz', kind: 'tar' });
  assert.throws(() => releaseFile(V, 'win32', 'ia32'), /no Firefox build for win32 ia32/);
  assert.deepEqual(releaseFile(V, 'darwin', 'arm64'), { path: 'mac/en-US/Firefox 153.9.0esr.dmg', kind: 'dmg' });
  assert.throws(() => releaseFile(V, 'freebsd', 'x64'), /no Firefox build/);
});

test('the Firefox folder inside an unpacked build', () => {
  assert.equal(firefoxFolder('/x', 'exe'), join('/x', 'core'));
  assert.equal(firefoxFolder('/x', 'tar'), join('/x', 'firefox'));
  assert.equal(firefoxFolder('/x', 'dmg'), join('/x', 'Firefox.app', 'Contents', 'Resources'));
  assert.throws(() => firefoxFolder('/x', 'zip'), /Unknown build kind/);
});

const SUMS = [
  '87a3d06b0737258f1722ec0453897a5a375ecd69f76aa0cee119e49b400dfdc4  linux-aarch64/en-US/firefox-153.9.0esr.tar.xz',
  '3709d9c6d82c2af9b343cf0cd4acedaeecbc4c923f122a48836ad01aa830c2a0  win64-aarch64/en-US/Firefox Setup 153.9.0esr.exe',
  '7D63BD167A5BD61FB3A2B3CE2E49F56C6F56A1A28472BB4284D63BFBEFA002C0  win64/en-US/Firefox Setup 153.9.0esr.exe',
  '1111111111111111111111111111111111111111111111111111111111111111  win64/en-US/Firefox Setup 153.9.0esr.exe.asc',
  'not a checksum line',
  '',
].join('\r\n');

test('checksum lookup finds the exact path, spaces included', () => {
  assert.equal(checksumFor(SUMS, 'win64/en-US/Firefox Setup 153.9.0esr.exe'), '7d63bd167a5bd61fb3a2b3ce2e49f56c6f56a1a28472bb4284d63bfbefa002c0');
  assert.equal(checksumFor(SUMS, 'linux-aarch64/en-US/firefox-153.9.0esr.tar.xz'), '87a3d06b0737258f1722ec0453897a5a375ecd69f76aa0cee119e49b400dfdc4');
  assert.equal(checksumFor(SUMS, 'en-US/Firefox Setup 153.9.0esr.exe'), null);
  assert.equal(checksumFor(SUMS, 'win64/en-US/Firefox Setup 153.9.0esr'), null);
  assert.equal(checksumFor('a'.repeat(64) + ' *bin/file', 'bin/file'), 'a'.repeat(64));
});

test('checksum lookup refuses a file listed with two different checksums', () => {
  const twice = `${'a'.repeat(64)}  f.exe\n${'a'.repeat(64)}  f.exe\n`;
  assert.equal(checksumFor(twice, 'f.exe'), 'a'.repeat(64));
  assert.throws(() => checksumFor(`${twice}${'b'.repeat(64)}  f.exe\n`, 'f.exe'), /listed twice/);
});

test('smoke test options', () => {
  assert.deepEqual(smokeOptions(['--firefox', 'ff']), { firefox: resolve('ff'), headless: false, built: false, shots: null, port: 2829, timeout: 300, part: 1, parts: 1, only: [] });
  assert.equal(smokeOptions(['--firefox', 'ff', '--built']).built, true);
  assert.deepEqual(smokeOptions(['--firefox', 'ff', '--headless', '--shots', 'out', '--port', '2900', '--timeout', '60']),
    { firefox: resolve('ff'), headless: true, built: false, shots: resolve('out'), port: 2900, timeout: 60, part: 1, parts: 1, only: [] });
  assert.equal(smokeOptions(['--firefox=ff', '--port=3000']).port, 3000);
  assert.equal(smokeOptions([], { VITRE_FIREFOX: 'env-ff' }).firefox, resolve('env-ff'));
  assert.equal(smokeOptions(['--firefox', 'ff', '--part', '2/4']).parts, 4);
  assert.deepEqual(smokeOptions(['--firefox', 'ff', '--only', 'The Clock|Notes']).only, ['the clock', 'notes']);
  for (const part of ['0/4', '5/4', '2', 'x']) assert.throws(() => smokeOptions(['--firefox', 'ff', '--part', part]), /--part/);
  assert.throws(() => smokeOptions([]), /--firefox/);
  assert.throws(() => smokeOptions(['--firefox', 'ff', '--port', 'abc']), /--port/);
  assert.throws(() => smokeOptions(['--firefox', 'ff', '--port', '80']), /--port/);
  assert.throws(() => smokeOptions(['--firefox', 'ff', '--timeout', '0']), /--timeout/);
  assert.throws(() => smokeOptions(['--firefox', 'ff', '--shot', 'x']), /--shot/);
  assert.throws(() => smokeOptions(['--firefox', 'ff', 'extra']), /extra/);
});

test('fetch options', () => {
  assert.deepEqual(fetchOptions([], '/repo'), { dest: resolve('/repo', '.firefox', 'esr'), force: false });
  assert.deepEqual(fetchOptions(['--dest', 'dl', '--force'], '/repo'), { dest: resolve('dl'), force: true });
  assert.throws(() => fetchOptions(['--to', 'x'], '/repo'), /--to/);
});

test('only Vitre errors fail the console check', () => {
  const entries = [
    { error: true, source: 'chrome://vitre/content/ui/sidebar.mjs', message: 'TypeError: x is undefined' },
    { error: true, source: 'chrome://browser/content/browser.js', message: 'unrelated', stack: 'f@chrome://vitre/content/core/tabs.mjs:3:1' },
    { error: true, source: 'C:\\ff\\config.js', message: 'Vitre dev loader: boom' },
    { error: true, source: 'chrome://browser/content/vitre/ui/launcher.mjs', message: 'built: boom' },
    { error: true, source: 'chrome://browser/content/browser-init.js', message: 'NS_ERROR_ILLEGAL_VALUE', stack: '' },
    { error: false, source: 'chrome://vitre/content/ui/glass.css', message: 'Unknown property' },
    { error: true, source: null, message: null },
  ];
  assert.deepEqual(vitreErrors(entries).map(e => e.message), ['TypeError: x is undefined', 'unrelated', 'Vitre dev loader: boom', 'built: boom']);
  assert.deepEqual(vitreErrors([]), []);
});
