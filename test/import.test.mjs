import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { CURTAIN_TAG, importInto, INSTALLER_BRANDING, LOAD_TAG, replaceBlock, setNsisDefines } from '../scripts/import.mjs';
import { builtVersion } from '../scripts/release.mjs';
import { ENGINE } from '../scripts/engine-lib.mjs';

const NSI = `${Object.keys(INSTALLER_BRANDING).map(k => `!define ${k} "Mozilla Developer Preview"`).join('\n')}\n!define Channel "unofficial"\n`;

import { fakeAddons } from './helpers/addons.mjs';
import { originals, patchedFiles } from './patched-files.mjs';

const addons = fakeAddons();

function fakeEngine(dir = mkdtempSync(join(tmpdir(), 'vitre-engine-'))) {
  const w = (p, s) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); };
  w('browser/base/jar.mn', 'browser.jar:\n        content/browser/browser.xhtml  (content/browser.xhtml)\n');
  w('browser/base/content/browser.xhtml', '<html><head><title/></head><body/></html>\n');
  w('browser/app/profile/firefox.js', 'pref("a", 1);\n');
  w('browser/app/distribution/moz.build', 'DIST_SUBDIR = ""\n');
  w('browser/base/content/default-bookmarks.html', '<h1>B</h1>\n<dl><p>\n  <dl><p><a href="https://www.mozilla.org/">M</a></dl><p>\n</dl>\n</body>\n');
  for (const [path, text] of patchedFiles()) w(path, text);
  w('browser/branding/unofficial/configure.sh', 'MOZ_APP_DISPLAYNAME=Nightly\n');
  w('browser/branding/unofficial/default16.png', 'png');
  w('browser/branding/unofficial/branding.nsi', NSI);
  w('toolkit/mozapps/installer/windows/nsis/setup.ico', 'generic icon');
  w('other-licenses/7zstub/firefox/7zSD.Win32.sfx', 'stub');
  return dir;
}

test('two patches of one file give the file as it was before both', () => {
  const first = '--- a/f\n+++ b/f\n@@ -2,1 +2,3 @@\n two\n+new\n+newer\n';
  const second = '--- a/f\n+++ b/f\n@@ -1,1 +1,2 @@\n one\n+more\n@@ -7,2 +8,2 @@\n five\n-six\n+SIX\n';
  assert.deepEqual(originals(first, second), [['f', 'one\ntwo\n//\n//\nfive\nsix\n']]);
});

test('replaceBlock inserts once and replaces on rerun', () => {
  const a = replaceBlock('x\nanchor\ny', 'one', { anchor: 'anchor' });
  assert.equal(a, 'x\nanchor\n# vitre-begin\none\n# vitre-end\ny');
  const b = replaceBlock(a, 'two', { anchor: 'anchor' });
  assert.equal(b.match(/vitre-begin/g).length, 1);
  assert.ok(b.includes('two') && !b.includes('one'));
  assert.throws(() => replaceBlock('x', 'y', { anchor: 'missing' }), /Anchor not found: missing/);
  assert.throws(() => replaceBlock('x', 'y', { anchor: 'missing', file: 'a/b.mn' }), /Anchor not found in a\/b\.mn: missing/);
});

test('import copies UI, patches browser files and is idempotent', () => {
  const dir = fakeEngine();
  const log = () => {};
  importInto(dir, { addons, log });
  importInto(dir, { addons, log });
  // The built-in add-ons ship from distribution/extensions, listed once, and the ones allowed
  // in private windows are named in a pref.
  const distribution = readFileSync(join(dir, 'browser/app/distribution/moz.build'), 'utf8');
  assert.equal(distribution.match(/vitre-begin/g).length, 1);
  assert.ok(distribution.startsWith('DIST_SUBDIR = ""'));
  for (const addon of addons) {
    assert.ok(distribution.includes(`"extensions/${addon.id}.xpi"`), addon.name);
    assert.equal(readFileSync(join(dir, 'browser/app/distribution/extensions', `${addon.id}.xpi`), 'utf8'), `stand-in for ${addon.name}`);
  }
  assert.match(readFileSync(join(dir, 'browser/app/profile/firefox.js'), 'utf8'), /pref\("vitre\.addons\.privateBrowsing", "uBlock0@raymondhill\.net"\);/);
  const jar = readFileSync(join(dir, 'browser/base/jar.mn'), 'utf8');
  assert.equal(jar.match(/vitre-begin/g).length, 1);
  assert.ok(jar.includes('content/browser/vitre/vitre.mjs  (content/vitre/vitre.mjs)'));
  assert.ok(jar.includes('% override chrome://browser/content/aboutSessionRestore.xhtml chrome://vitre/content/hosts/firefox/comeback/index.html\n'));
  assert.ok(jar.includes('% content vitre %content/browser/vitre/ contentaccessible=yes\n'));
  for (const file of ['load.js', 'boot.mjs']) assert.ok(existsSync(join(dir, 'browser/base/content/vitre/hosts/firefox', file)));
  const xhtml = readFileSync(join(dir, 'browser/base/content/browser.xhtml'), 'utf8');
  for (const tag of [CURTAIN_TAG, LOAD_TAG]) {
    assert.equal(xhtml.split(tag).length, 2, 'once');
    assert.ok(xhtml.indexOf(tag) < xhtml.indexOf('</head>'));
  }
  assert.ok(!CURTAIN_TAG.includes('defer'), 'the curtain is drawn before the first paint');
  assert.equal(readFileSync(join(dir, 'browser/base/content/default-bookmarks.html'), 'utf8'), '<h1>B</h1>\n<dl><p>\n</dl>\n</body>\n');
  const prefs = readFileSync(join(dir, 'browser/app/profile/firefox.js'), 'utf8');
  assert.ok(prefs.startsWith('pref("a", 1);'));
  assert.ok(prefs.includes(readFileSync(join(ENGINE, 'prefs', 'vitre.js'), 'utf8').trim()));
  assert.equal(readFileSync(join(dir, 'browser/branding/vitre/configure.sh'), 'utf8').includes('Vitre'), true);
  assert.ok(existsSync(join(dir, 'browser/branding/vitre/default16.png')));
  assert.ok(!existsSync(join(dir, 'browser/branding/vitre/README.md')));
  assert.ok(existsSync(join(dir, 'vitre-mozconfigs/windows')));
  const nsi = readFileSync(join(dir, 'browser/branding/vitre/branding.nsi'), 'utf8');
  assert.ok(nsi.includes('!define BrandFullName "Vitre"'));
  assert.ok(nsi.includes('!define CompanyName "Vitre"'));
  assert.ok(nsi.includes('!define Channel "unofficial"'));
  assert.ok(!nsi.includes('Mozilla Developer Preview'));
  assert.match(nsi, new RegExp(`^!define VitreVersion "${builtVersion(readFileSync(join(ENGINE, 'prefs', 'vitre.js'), 'utf8'))}"$`, 'm'), 'for the list of apps (patch 0028)');
  // The unofficial branding is left as it was.
  assert.equal(readFileSync(join(dir, 'browser/branding/unofficial/branding.nsi'), 'utf8'), NSI);
});

test('patches go into a tree that a repository around it ignores, and it gets none of its own', () => {
  const around = mkdtempSync(join(tmpdir(), 'vitre-around-'));
  spawnSync('git', ['init', '-q'], { cwd: around });
  writeFileSync(join(around, '.gitignore'), 'src/\n');
  mkdirSync(join(around, 'src'));
  const dir = fakeEngine(join(around, 'src')), said = [];
  const { patches } = importInto(dir, { addons, log: line => said.push(line) });
  assert.ok(patches > 0);
  assert.equal(said.filter(line => line.startsWith('patch: ')).length, patches);
  const [[path, text]] = patchedFiles();
  assert.notEqual(readFileSync(join(dir, path), 'utf8'), text, 'the file is really patched');
  importInto(dir, { addons, log: line => said.push(line) });
  assert.equal(said.filter(line => line.endsWith('already applied')).length, patches);
  assert.ok(!existsSync(join(dir, '.git')), "Mozilla's build would ask it for the date of a commit");
});

test('setNsisDefines changes only the named defines and refuses missing ones', () => {
  const text = '# c\n!define A "x"\n!define   B  "y"\n!define C "z"\n';
  assert.equal(setNsisDefines(text, { A: 'one', B: '$1 two' }), '# c\n!define A "one"\n!define   B  "$1 two"\n!define C "z"\n');
  assert.throws(() => setNsisDefines(text, { D: 'd' }, 'f.nsi'), /f\.nsi has no !define D/);
});

test('import refuses a folder that is not a Firefox tree', () => {
  assert.throws(() => importInto(mkdtempSync(join(tmpdir(), 'vitre-empty-')), { log() {} }), /does not look like/);
});

test('imported UI files are stamped now, so an incremental build picks every change up', async () => {
  const { statSync, readdirSync } = await import('node:fs');
  const engine = fakeEngine();
  const before = Date.now() - 2000;
  importInto(engine, { addons, log: () => {} });
  const dir = join(engine, 'browser', 'base', 'content', 'vitre');
  const mtime = statSync(join(dir, 'vitre.mjs')).mtimeMs;
  assert.ok(mtime >= before, `stamped ${new Date(mtime).toISOString()}`);
  assert.ok(readdirSync(dir).length > 0);
});
