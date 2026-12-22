// The shape of the code itself (docs/architecture.md): which layer may use which, and that
// what a file takes from another is there and is used. A name a browser module imports in vain
// stops the whole window from loading, so it is better found here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const nameOf = file => relative(SRC, file).replaceAll('\\', '/');
const files = readdirSync(SRC, { recursive: true }).filter(f => f.endsWith('.mjs')).map(f => join(SRC, f));
const code = new Map(files.map(file => [file, readFileSync(file, 'utf8')]));

// [{ names: [{ name, as }], from }] of a file's own imports.
function importsOf(file) {
  return [...code.get(file).matchAll(/^import\s*(?:\{([^}]*)\}\s*from\s*)?'(\.[^']+)'/gm)].map(([, names = '', from]) => ({
    from: resolve(dirname(file), from),
    names: names.split(',').map(n => n.trim()).filter(Boolean).map(n => { const [name, as = name] = n.split(/\s+as\s+/); return { name, as }; }),
  }));
}

function exportsOf(file) {
  const src = code.get(file);
  const declared = [...src.matchAll(/^export (?:async )?(?:const|let|class|function\*?) ([\w$]+)/gm)].map(m => m[1]);
  // export const A = 1, B = 2;
  const more = [...src.matchAll(/^export const (.+)$/gm)].flatMap(m => [...m[1].matchAll(/(?:^|, )([\w$]+) = /g)].map(x => x[1]));
  const listed = [...src.matchAll(/^export \{([^}]*)\}/gm)].flatMap(m => m[1].split(',').map(n => n.trim().split(/\s+as\s+/).at(-1)));
  return new Set([...declared, ...more, ...listed]);
}

test('a layer uses only itself and those under it', () => {
  // core knows nothing of a page, ui nothing of a browser. A host has the contract's helpers from
  // core, and boot.mjs is where it all comes together.
  const MAY_USE = { core: ['core'], ui: ['core', 'ui'], hosts: ['core', 'hosts'] };
  const wrong = [];
  for (const file of files) {
    const layer = nameOf(file).split('/')[0], may = MAY_USE[layer];
    if (!may || file.endsWith('boot.mjs')) continue;
    for (const { from } of importsOf(file)) {
      if (!may.includes(nameOf(from).split('/')[0])) wrong.push(`${nameOf(file)} uses ${nameOf(from)}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('what a file imports is there and is used', () => {
  const wrong = [];
  for (const file of files) {
    const own = code.get(file).replace(/^import[\s\S]*?;$/gm, '');
    for (const { from, names } of importsOf(file)) {
      if (!code.has(from)) { wrong.push(`${nameOf(file)} asks for ${nameOf(from)}, which is not there`); continue; }
      const there = exportsOf(from);
      for (const { name, as } of names) {
        if (!there.has(name)) wrong.push(`${nameOf(from)} has no ${name} for ${nameOf(file)}`);
        if (!new RegExp(`(?<![\\w$])${as.replaceAll('$', '\\$')}(?![\\w$])`).test(own)) wrong.push(`${nameOf(file)} does not use ${as}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});
