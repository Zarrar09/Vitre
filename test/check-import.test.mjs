import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { importInto, INSTALLER_BRANDING } from '../scripts/import.mjs';
import { checkAnchors, checkResult } from '../scripts/check-import.mjs';

import { fakeAddons } from './helpers/addons.mjs';
import { patchedFiles } from './patched-files.mjs';

const addons = fakeAddons();

function fakeEngine() {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-check-'));
  const w = (p, s) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); };
  w('browser/base/jar.mn', 'browser.jar:\n        content/browser/browser.xhtml  (content/browser.xhtml)\n');
  w('browser/base/content/browser.xhtml', '<html><head><title/></head><body/></html>\n');
  w('browser/app/profile/firefox.js', 'pref("a", 1);\n');
  w('browser/app/distribution/moz.build', 'DIST_SUBDIR = ""\n');
  w('browser/base/content/default-bookmarks.html', '<h1>B</h1>\n<dl><p>\n  <dl><p><a href="https://www.mozilla.org/">M</a></dl><p>\n</dl>\n</body>\n');
  for (const [path, text] of patchedFiles()) w(path, text);
  w('browser/branding/unofficial/configure.sh', 'MOZ_APP_DISPLAYNAME=Nightly\n');
  w('browser/branding/unofficial/branding.nsi', Object.keys(INSTALLER_BRANDING).map(k => `!define ${k} "x"`).join('\n') + '\n');
  w('toolkit/mozapps/installer/windows/nsis/setup.ico', 'generic icon');
  w('other-licenses/7zstub/firefox/7zSD.Win32.sfx', 'stub');
  return dir;
}

test('a tree with the anchors passes before the import', () => {
  assert.deepEqual(checkAnchors(fakeEngine()), []);
});

test('a missing installer define is reported before the import', () => {
  const dir = fakeEngine();
  writeFileSync(join(dir, 'browser/branding/unofficial/branding.nsi'), '!define BrandFullName "x"\n');
  const problems = checkAnchors(dir);
  assert.ok(problems.some(p => p.includes('branding.nsi: no !define CompanyName')));
});

test('a moved anchor is reported with the file and the anchor', () => {
  const dir = fakeEngine();
  writeFileSync(join(dir, 'browser/base/jar.mn'), 'browser.jar.renamed:\n');
  writeFileSync(join(dir, 'browser/base/content/browser.xhtml'), '<html></html>\n');
  rmSync(join(dir, 'browser/branding/unofficial'), { recursive: true });
  const problems = checkAnchors(dir);
  assert.equal(problems.length, 3);
  assert.ok(problems.some(p => p.startsWith('browser/base/jar.mn: anchor "browser.jar:" not found')));
  assert.ok(problems.some(p => p.startsWith('browser/base/content/browser.xhtml: anchor "</head>" not found')));
  assert.ok(problems.some(p => p.startsWith('browser/branding/unofficial: folder not found')));
});

test('a missing file is reported by name', () => {
  const dir = fakeEngine();
  rmSync(join(dir, 'browser/app/profile/firefox.js'));
  assert.deepEqual(checkAnchors(dir), [`browser/app/profile/firefox.js: file not found in ${dir}`]);
});

test('the result of the import passes the check', () => {
  const dir = fakeEngine();
  assert.ok(checkResult(dir).length > 0, 'an engine tree before the import fails');
  importInto(dir, { addons, log() {} });
  assert.deepEqual(checkResult(dir), []);
  importInto(dir, { addons, log() {} });
  assert.deepEqual(checkResult(dir), []);
});

test('each missing part of the result is reported', () => {
  const dir = fakeEngine();
  importInto(dir, { addons, log() {} });
  const edit = (p, fn) => writeFileSync(join(dir, p), fn(readFileSync(join(dir, p), 'utf8')));

  edit('browser/base/jar.mn', t => t.replace(/ {8}content\/browser\/vitre\/vitre\.mjs.*\n/, ''));
  edit('browser/base/content/browser.xhtml', t => t.replace('firefox/load.js', 'firefox/other.js'));
  edit('browser/app/profile/firefox.js', t => t.replace('// vitre-begin', '// begin'));
  rmSync(join(dir, 'browser/branding/vitre'), { recursive: true });

  const problems = checkResult(dir);
  assert.ok(problems.some(p => /^browser\/base\/jar\.mn: 1 Vitre file\(s\) not listed, first is src\/vitre\.mjs/.test(p)), problems.join('\n'));
  assert.ok(problems.some(p => /^browser\/base\/content\/browser\.xhtml: the load script tag is missing/.test(p)));
  assert.ok(problems.some(p => /^browser\/app\/profile\/firefox\.js: no "\/\/ vitre-begin"/.test(p)));
  assert.ok(problems.some(p => /^browser\/branding\/vitre: folder not found/.test(p)));

  // The curtain's tag is told apart from the one that loads Vitre.
  importInto(dir, { addons, log() {} });
  edit('browser/base/content/browser.xhtml', t => t.replace('curtain/load.js', 'curtain/other.js'));
  assert.ok(checkResult(dir).some(p => /^browser\/base\/content\/browser\.xhtml: the curtain's script tag is missing/.test(p)));
});
