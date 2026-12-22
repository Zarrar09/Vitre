// Shared helpers for the engine scripts.
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const ENGINE = join(ROOT, 'engine');
export const SRC = join(ENGINE, 'src');
export const CACHE = join(ENGINE, 'cache');

// The folder in the source tree that a build goes to, as the mozconfigs have it. The one for people
// to install is short because Windows is short of room for paths there (excessPath).
export const objdir = ({ release = false } = {}) => (release ? 'obj-r' : 'obj-vitre');

// By how many characters the source tree's own path is too long for a build, or 0. make on Windows
// opens no path over 259, and it joins the deepest file to the folder it works in as it stands.
// Without this a build stops at its very end, with "No rule to make target".
const LONGEST_PATH = 259;
const DEEPEST_FILE = '/toolkit/library/build/../../../third_party/libwebrtc/modules/congestion_controller/' +
  'goog_cc_scream_network_controller/goog_cc_scream_network_controller_gn/Unified_cpp_etwork_controller_gn0.obj';
export function excessPath(src, { release = false } = {}, platform = process.platform) {
  if (platform !== 'win32') return 0;
  // mach makes the first of a release's two builds in a folder of this name inside the other.
  const longest = `${src}/${objdir({ release })}${release ? '/instrumented' : ''}${DEEPEST_FILE}`;
  return Math.max(0, longest.length - LONGEST_PATH);
}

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
