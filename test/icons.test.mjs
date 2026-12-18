// The Fluent icon set Vitre carries: every icon the UI asks for exists, and the generator
// only accepts plain 20 px path icons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ICONS as VENDORED, VIEWBOX } from '../src/ui/icons.mjs';
import { ICONS as SOURCES, pathsOf, render } from '../scripts/fluent-icons.mjs';

test('every icon the interface uses is in the vendored set', () => {
  const dir = new URL('../src/ui/', import.meta.url);
  const used = new Set();
  for (const f of readdirSync(dir).filter(f => f.endsWith('.mjs'))) {
    for (const m of readFileSync(join(dir.pathname.replace(/^\/(\w:)/, '$1'), f), 'utf8').matchAll(/\bicon\('([a-z]+)'\)/g)) used.add(m[1]);
  }
  assert.ok(used.size > 5, 'found the icon calls');
  for (const name of used) assert.ok(VENDORED[name], `${name} is vendored`);
});

test('the vendored set matches the generator list', () => {
  assert.deepEqual(Object.keys(VENDORED).sort(), Object.keys(SOURCES).sort());
  assert.equal(VIEWBOX, '0 0 20 20');
  for (const [name, paths] of Object.entries(VENDORED)) assert.ok(paths.length && paths.every(d => /^[Mm]/.test(d)), name);
});

test('the generator takes plain path icons and refuses anything else', () => {
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><path d="M1 1h2"/></svg>';
  assert.deepEqual(pathsOf(ok), ['M1 1h2']);
  assert.throws(() => pathsOf(ok.replace('<path', '<script>x</script><path')));
  assert.throws(() => pathsOf(ok.replace('0 0 20 20', '0 0 24 24')));
  assert.throws(() => pathsOf(ok.replace('<path d', '<path transform="scale(2)" d')));
  assert.match(render({ a: ['M1 1h2'] }), /Copyright \(c\) 2020 Microsoft Corporation[\s\S]*a: \["M1 1h2"\]/);
});
