import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { importInto, replaceBlock } from '../scripts/import.mjs';

function fakeEngine() {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-engine-'));
  const w = (p, s) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); };
  w('browser/base/jar.mn', 'browser.jar:\n        content/browser/browser.xhtml  (content/browser.xhtml)\n');
  w('browser/base/content/browser.xhtml', '<html><head><title/></head><body/></html>\n');
  w('browser/app/profile/firefox.js', 'pref("a", 1);\n');
  w('browser/branding/unofficial/configure.sh', 'MOZ_APP_DISPLAYNAME=Nightly\n');
  w('browser/branding/unofficial/default16.png', 'png');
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
  importInto(dir, { log });
  importInto(dir, { log });
  const jar = readFileSync(join(dir, 'browser/base/jar.mn'), 'utf8');
  assert.equal(jar.match(/vitre-begin/g).length, 1);
  assert.ok(jar.includes('content/browser/vitre/vitre.mjs  (content/vitre/vitre.mjs)'));
  assert.ok(existsSync(join(dir, 'browser/base/content/vitre/hosts/firefox/boot.mjs')));
  const xhtml = readFileSync(join(dir, 'browser/base/content/browser.xhtml'), 'utf8');
  assert.equal(xhtml.match(/boot\.mjs/g).length, 1);
  assert.ok(xhtml.indexOf('boot.mjs') < xhtml.indexOf('</head>'));
  const prefs = readFileSync(join(dir, 'browser/app/profile/firefox.js'), 'utf8');
  assert.ok(prefs.startsWith('pref("a", 1);'));
  assert.ok(prefs.includes('dom.ipc.processCount'));
  assert.equal(readFileSync(join(dir, 'browser/branding/vitre/configure.sh'), 'utf8').includes('Vitre'), true);
  assert.ok(existsSync(join(dir, 'browser/branding/vitre/default16.png')));
  assert.ok(!existsSync(join(dir, 'browser/branding/vitre/README.md')));
  assert.ok(existsSync(join(dir, 'vitre-mozconfigs/windows')));
});

test('import refuses a folder that is not a Firefox tree', () => {
  assert.throws(() => importInto(mkdtempSync(join(tmpdir(), 'vitre-empty-')), { log() {} }), /does not look like/);
});
