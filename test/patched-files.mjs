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

// Lines the patch does not show are filled with "//". A patch that shows less than three lines after
// its last change shows the end of the file.
export function originals(patch) {
  const files = new Map();
  let file = null, at = 0, left = 0;
  for (const line of patch.split(/\r?\n/)) {
    const name = left ? null : /^--- a\/(\S+)/.exec(line);
    const hunk = left ? null : /^@@ -(\d+)(?:,(\d+))? /.exec(line);
    if (name) files.set(name[1], file = { lines: [], after: 0 });
    else if (hunk) { at = Number(hunk[1]) - 1; left = Number(hunk[2] ?? 1); }
    else if (line.startsWith('+')) { if (file) file.after = 0; }
    else if (left) { file.lines[at++] = line.slice(1); file.after = line.startsWith('-') ? 0 : file.after + 1; left--; }
  }
  return [...files].map(([path, { lines, after }]) => [path, Array.from(lines, l => l ?? '//').join('\n') + (after < 3 ? '\n' : '\n//\n')]);
}
