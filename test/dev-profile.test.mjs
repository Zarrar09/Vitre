import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installUi, installLoader, removeLoader, firefoxBinary, launchArgs, vitreUserPrefs } from '../scripts/dev-profile.mjs';

test('the UI is copied into the profile chrome folder with a relative manifest', () => {
  const profile = mkdtempSync(join(tmpdir(), 'vitre-profile-'));
  const dir = installUi(profile);
  assert.equal(readFileSync(join(dir, 'chrome.manifest'), 'utf8'), 'content vitre src/\n');
  assert.ok(existsSync(join(dir, 'src', 'hosts', 'firefox', 'VitrePointerChild.sys.mjs')));
  assert.ok(existsSync(join(dir, 'src', 'vitre.mjs')));
  // A second run replaces the copy instead of failing.
  installUi(profile);
});

test('the loader goes in and comes out of a Firefox folder', () => {
  const ff = mkdtempSync(join(tmpdir(), 'vitre-ff-'));
  writeFileSync(join(ff, process.platform === 'win32' ? 'firefox.exe' : 'firefox'), '');
  assert.ok(firefoxBinary(ff));
  installLoader(ff);
  assert.ok(existsSync(join(ff, 'config.js')));
  assert.ok(existsSync(join(ff, 'defaults', 'pref', 'config-prefs.js')));
  removeLoader(ff);
  assert.equal(existsSync(join(ff, 'config.js')), false);
  mkdirSync(join(ff, 'empty'));
  assert.equal(firefoxBinary(join(ff, 'empty')), null);
  // A Vitre build.
  const built = join(ff, 'built');
  mkdirSync(built);
  writeFileSync(join(built, process.platform === 'win32' ? 'vitre.exe' : 'vitre'), '');
  assert.match(firefoxBinary(built), /vitre(\.exe)?$/);
});

test('user prefs and launch arguments', () => {
  assert.ok(vitreUserPrefs().split('\n').filter(l => l.startsWith('pref(')).length === 0);
  assert.match(vitreUserPrefs(), /user_pref\("browser\.tabs\.unloadOnLowMemory", true\)/);
  // A user.js cannot lock a pref: the file would end at the first that tries.
  assert.match(vitreUserPrefs(), /user_pref\("browser\.urlbar\.quicksuggest\.enabled", false\);/);
  const a = launchArgs('/p', ['https://example.com/']);
  assert.deepEqual(a.slice(0, 3), ['-profile', '/p', '-no-remote']);
  assert.equal(a.at(-1), 'https://example.com/');
  assert.equal(a.includes('-wait-for-browser'), process.platform === 'win32');
});
