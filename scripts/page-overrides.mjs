// Pages of Vitre's that open in place of Firefox's own (engine/page-overrides.json: Firefox's
// address and the file in src/), as lines for a chrome manifest. Such a page keeps the address
// Firefox gave it, about:something, so what it loads it has to name in full: chrome://vitre/content/
// is src/ in a build and in a profile for trying things out.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from './engine-lib.mjs';

// path: where src/ is, as the manifest has it. The page of a crashed tab is a page as a website is,
// so what it loads has to be open to those.
export function pageOverrides(path) {
  const pages = JSON.parse(readFileSync(join(ENGINE, 'page-overrides.json'), 'utf8'));
  return [`content vitre ${path} contentaccessible=yes`, ...Object.entries(pages).map(([theirs, ours]) => `override ${theirs} chrome://vitre/content/${ours}`)];
}
