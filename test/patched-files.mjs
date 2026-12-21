// The Firefox files that engine/patches changes, as they are before, for tests that import into
// a made up source tree. Each patch says what it expects and on which lines, so a new patch
// needs nothing here.

import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PATCHES = join(dirname(fileURLToPath(import.meta.url)), '..', 'engine', 'patches');

// Returns [[path, text], ...].
export function patchedFiles() {
  return readdirSync(PATCHES).filter(f => f.endsWith('.patch')).flatMap(f => originals(readFileSync(join(PATCHES, f), 'utf8')));
}

// Lines the patch does not show are filled with "//".
export function originals(patch) {
  const files = new Map();
  let lines = null, at = 0, left = 0;
  for (const line of patch.split(/\r?\n/)) {
    const file = left ? null : /^--- a\/(\S+)/.exec(line);
    const hunk = left ? null : /^@@ -(\d+)(?:,(\d+))? /.exec(line);
    if (file) files.set(file[1], lines = []);
    else if (hunk) { at = Number(hunk[1]) - 1; left = Number(hunk[2] ?? 1); }
    else if (left && !line.startsWith('+')) { lines[at++] = line.slice(1); left--; }
  }
  return [...files].map(([path, known]) => [path, Array.from(known, l => l ?? '//').join('\n') + '\n//\n']);
}
