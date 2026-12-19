import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { importInto, replaceBlock, setNsisDefines, INSTALLER_BRANDING } from '../scripts/import.mjs';
import { ENGINE } from '../scripts/engine-lib.mjs';

const NSI = `${Object.keys(INSTALLER_BRANDING).map(k => `!define ${k} "Mozilla Developer Preview"`).join('\n')}\n!define Channel "unofficial"\n`;

const MOZ_CONFIGURE = '\n\nimply_option("MOZ_APP_VENDOR", "Mozilla")\nimply_option("MOZ_APP_ID", "{ec8030f7-c20a-464f-9b0e-13a3a9e97384}")\n# Include the DevTools client, not just the server (which is the default)\nimply_option("MOZ_DEVTOOLS", "all")\nimply_option("BROWSER_CHROME_URL", "chrome://browser/content/browser.xhtml")\n';

import { fakeAddons } from './helpers/addons.mjs';

const addons = fakeAddons();

const MEDIA_CONTROLLER = '//\n'.repeat(69) + '  undefined seekForward(double seekOffset);\n  undefined skipAd();\n  undefined seekTo(double seekTime, optional boolean fastSeek = false);\n};\n\n[ChromeOnly,Exposed=Window,HeaderFile="mozilla/dom/MediaControlService.h"]\nnamespace MediaControlService {\n};\n';

function fakeEngine() {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-engine-'));
  const w = (p, s) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); };
  w('browser/base/jar.mn', 'browser.jar:\n        content/browser/browser.xhtml  (content/browser.xhtml)\n');
  w('browser/base/content/browser.xhtml', '<html><head><title/></head><body/></html>\n');
  w('browser/app/profile/firefox.js', 'pref("a", 1);\n');
  w('browser/app/distribution/moz.build', 'DIST_SUBDIR = ""\n');
  // The lines engine/patches/0001-firefox-user-agent.patch changes, at the same place.
  w('browser/moz.configure', '# 1\n# 2\n# 3\n# 4\n# 5\n# 6\n# 7\n# 8\n# 9\n# 10\n# 11' + MOZ_CONFIGURE);
  // The lines engine/patches/0002-media-controller-volume.patch changes, at line 70 as in Firefox.
  w('dom/chrome-webidl/MediaController.webidl', MEDIA_CONTROLLER);
  w('browser/branding/unofficial/configure.sh', 'MOZ_APP_DISPLAYNAME=Nightly\n');
  w('browser/branding/unofficial/default16.png', 'png');
  w('browser/branding/unofficial/branding.nsi', NSI);
  w('toolkit/mozapps/installer/windows/nsis/setup.ico', 'generic icon');
  w('other-licenses/7zstub/firefox/7zSD.Win32.sfx', 'stub');
  return dir;
}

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
  assert.ok(existsSync(join(dir, 'browser/base/content/vitre/hosts/firefox/boot.mjs')));
  const xhtml = readFileSync(join(dir, 'browser/base/content/browser.xhtml'), 'utf8');
  assert.equal(xhtml.match(/boot\.mjs/g).length, 1);
  assert.ok(xhtml.indexOf('boot.mjs') < xhtml.indexOf('</head>'));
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
  // The unofficial branding is left as it was.
  assert.equal(readFileSync(join(dir, 'browser/branding/unofficial/branding.nsi'), 'utf8'), NSI);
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
