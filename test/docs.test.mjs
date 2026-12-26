// The README and the guides lead only to pictures, pages and headings that are there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const pages = ['README.md', 'CONTRIBUTING.md', ...readdirSync(new URL('docs/', root)).filter(name => name.endsWith('.md')).map(name => `docs/${name}`)];
const read = url => readFileSync(url, 'utf8').replace(/```[\s\S]*?```/g, '');

// The name GitHub gives a heading in a link.
const slug = heading => heading.toLowerCase().replace(/[`*]/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
const headings = text => [...text.matchAll(/^#+ (.+)$/gm)].map(([, heading]) => slug(heading));
const links = text => [...text.matchAll(/\]\(([^)\s]+)\)|\b(?:src|srcset|href)="([^"]+)"/g)].map(m => m[1] ?? m[2]).filter(to => !/^\w+:/.test(to));

for (const page of pages) test(`${page} leads to what is there`, () => {
  const here = new URL(page, root);
  for (const to of links(read(here))) {
    const [path, heading] = to.split('#'), target = path ? new URL(path, here) : here;
    assert.ok(existsSync(target), `${to} is missing`);
    if (heading) assert.ok(headings(read(target)).includes(heading), `${to}: no such heading`);
  }
});
