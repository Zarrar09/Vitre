// The Firefox files that engine/patches changes, as they are before, for tests that import into
// a made up source tree. Each patch says what it expects and on which lines, so a new patch
// needs nothing here.

import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PATCHES = join(dirname(fileURLToPath(import.meta.url)), '..', 'engine', 'patches');

// Returns [[path, text], ...].
export function patchedFiles() {
  return originals(...readdirSync(PATCHES).filter(f => f.endsWith('.patch')).sort().map(f => readFileSync(join(PATCHES, f), 'utf8')));
}

// Lines the patches do not show are filled with "//". One that shows less than three lines after
// its last change shows the end of the file. A later patch counts its lines with those the earlier
// ones added, so for it they are counted out again; none may be on lines that an earlier one added.
export function originals(...patches) {
  const files = new Map();
  for (const patch of patches) {
    let file = null, at = 0, left = 0, isLast = false;
    for (const line of patch.split(/\r?\n/)) {
      const name = left ? null : /^--- a\/(\S+)/.exec(line);
      const hunk = left ? null : /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? /.exec(line);
      if (name) {
        if (!files.has(name[1])) files.set(name[1], { lines: [], after: 0, added: [] });
        file = files.get(name[1]);
        file.added.push([]);
      } else if (hunk) {
        const [from, had, to, has] = [hunk[1], hunk[2] ?? 1, hunk[3], hunk[4] ?? 1].map(Number);
        at = file.added.slice(0, -1).reduceRight((n, hunks) => n - hunks.reduce((sum, { end, by }) => sum + (end <= n ? by : 0), 0), from - 1);
        file.added.at(-1).push({ end: to - 1 + has, by: has - had });
        left = had;
        isLast = at >= file.lines.length;
      } else if (line.startsWith('+')) { if (file && isLast) file.after = 0; }
      else if (left) {
        file.lines[at++] = line.slice(1);
        if (isLast) file.after = line.startsWith('-') ? 0 : file.after + 1;
        left--;
      }
    }
  }
  return [...files].map(([path, { lines, after }]) => [path, Array.from(lines, l => l ?? '//').join('\n') + (after < 3 ? '\n' : '\n//\n')]);
}
