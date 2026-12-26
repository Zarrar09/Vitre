import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compiledFrom, isStillCompiledFrom, needsCompiling, noteCompiled } from '../scripts/compiled-from.mjs';

const patch = (...files) => files.map(file => `--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-a\n+b\n`).join('');

function engine() {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-from-'));
  for (const folder of ['mozconfigs', 'patches', 'obj']) mkdirSync(join(dir, folder));
  const write = (path, text) => writeFileSync(join(dir, path), text);
  write('firefox.json', '{ "version": "1" }');
  write('mozconfigs/release', 'ac_add_options --enable-lto\n');
  write('patches/0001-sound.patch', patch('dom/media/Sound.cpp'));
  return { dir, obj: join(dir, 'obj'), write };
}

test('a patch needs the compiler unless all it changes is packed as it is', () => {
  assert.equal(needsCompiling(patch('browser/a.sys.mjs', 'toolkit/b.ftl', 'c.css', 'browser/installer/package-manifest.in', 'browser/installer/windows/nsis/a.nsi', 'b.nsh')), false);
  assert.equal(needsCompiling(patch('browser/a.sys.mjs', 'widget/w.cpp')), true);
  assert.equal(needsCompiling(patch('browser/moz.configure')), true);
  assert.equal(needsCompiling(''), true, 'one that cannot be read');
});

test('a build can be packed again until what it was compiled from changes', () => {
  const { dir, obj, write } = engine();
  assert.equal(isStillCompiledFrom(obj, dir), false, 'never noted');
  noteCompiled(obj, compiledFrom(dir));
  assert.equal(isStillCompiledFrom(obj, dir), true);
  write('patches/0002-words.patch', patch('toolkit/words.ftl'));
  assert.equal(isStillCompiledFrom(obj, dir), true, 'words are not compiled');
  write('patches/0003-window.patch', patch('widget/w.cpp'));
  assert.equal(isStillCompiledFrom(obj, dir), false);
});

test('another engine or other options are not the same build', () => {
  for (const [path, text] of [['firefox.json', '{ "version": "2" }'], ['mozconfigs/release', '']]) {
    const { dir, obj, write } = engine();
    noteCompiled(obj, compiledFrom(dir));
    write(path, text);
    assert.equal(isStillCompiledFrom(obj, dir), false, path);
  }
});
