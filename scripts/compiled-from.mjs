// What the compiled part of an engine build was made from. A release is packed again without the
// hours of compiling (build-engine.mjs --repack) only as long as that is still the same: everything
// else of Vitre is files that go into the package as they are.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// What a patch may change without a compiler. Anything it does not know counts as compiled.
const PACKED_AS_IT_IS = /(\.(js|mjs|css|ftl|svg|html|xhtml|nsi|nsh)|\/package-manifest\.in)$/;
const NOTE = 'vitre-compiled-from';

export function needsCompiling(patch) {
  const files = [...patch.matchAll(/^\+\+\+ b\/(\S+)/gm)].map(m => m[1]);
  return !files.length || files.some(file => !PACKED_AS_IT_IS.test(file));
}

// engine: Vitre's engine folder. Returns one word for the source it is pinned to, its build options
// and its patches of what is compiled.
export function compiledFrom(engine) {
  const read = (...path) => readFileSync(join(engine, ...path), 'utf8').replaceAll('\r\n', '\n');
  const within = folder => readdirSync(join(engine, folder)).sort().map(name => [folder, name]);
  const parts = [
    read('firefox.json'),
    ...within('mozconfigs').map(path => read(...path)),
    ...within('patches').filter(([, name]) => name.endsWith('.patch')).map(path => read(...path)).filter(needsCompiling),
  ];
  return createHash('sha256').update(parts.join('\0')).digest('hex');
}

// source: what compiledFrom() said when the build began.
export function noteCompiled(objdir, source) {
  writeFileSync(join(objdir, NOTE), source);
}

export function isStillCompiledFrom(objdir, engine) {
  try {
    return readFileSync(join(objdir, NOTE), 'utf8') === compiledFrom(engine);
  } catch {
    return false;                                    // never built, or by a version without the note
  }
}
