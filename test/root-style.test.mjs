// What is set on the root is inherited by everything in the window. A new value there gives each element
// a new style, which takes longer than a frame (issue #453), so what comes and goes as someone browses
// is set on the parts that read it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const HOST = new URL('../src/hosts/firefox/', import.meta.url);
const COMES_AND_GOES = ['home', 'sidebar', 'side-panel', 'split', 'overlay', 'finding', 'welcome', 'controls', 'addressbar-at'];
const ROOT_ALONE = /^:root(\[[^\]]*\]|:(is|not)\([^()]*\))*$/;

// [selector, what is in it] of each rule without rules inside.
const rulesOf = css => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector, inside]) => [selector.trim(), inside]);

const leftOnRoot = css => rulesOf(css)
  .filter(([selector, inside]) => /--[\w-]+\s*:/.test(inside) && ROOT_ALONE.test(selector) && COMES_AND_GOES.some(name => new RegExp(`\\[data-vt-${name}[\\]=~]`).test(selector)))
  .map(([selector]) => selector);

test('a value that comes and goes is not on the root', () => {
  const found = readdirSync(HOST).filter(name => name.endsWith('.css'))
    .flatMap(name => leftOnRoot(readFileSync(new URL(name, HOST), 'utf8')).map(selector => `${name}: ${selector}`));
  assert.deepEqual(found, []);
});

test('the check sees one that is', () => {
  assert.deepEqual(leftOnRoot(':root[vitre][data-vt-home]:not([data-vt-split]) { --vt-tall: 48px; }'), [':root[vitre][data-vt-home]:not([data-vt-split])']);
  assert.deepEqual(leftOnRoot(':root[vitre][data-vt-home] #urlbar { --vt-tall: 48px; }'), []);
  assert.deepEqual(leftOnRoot(':root[vitre][data-vt-home] { color: red; }'), []);
  assert.deepEqual(leftOnRoot(':root[vitre][data-vt-topbar="always"] { --vt-tall: 48px; }'), []);
});
