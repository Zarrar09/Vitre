// Shared helpers for the engine scripts.
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const ENGINE = join(ROOT, 'engine');
export const SRC = join(ENGINE, 'src');
export const CACHE = join(ENGINE, 'cache');

// The folder in the source tree that a build goes to, as the mozconfigs have it.
export const objdir = ({ release = false } = {}) => (release ? 'obj-vitre-release' : 'obj-vitre');

export function readPin() {
  return JSON.parse(readFileSync(join(ENGINE, 'firefox.json'), 'utf8'));
}

export function sha256File(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path).on('data', d => hash.update(d)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });
}

export async function verifyFile(path, expected) {
  const actual = await sha256File(path);
  if (actual !== expected.toLowerCase()) {
    throw new Error(`Checksum mismatch for ${path}\n  expected ${expected}\n  actual   ${actual}`);
  }
  return actual;
}
