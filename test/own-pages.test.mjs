import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageSheet } from '../src/hosts/firefox/own-pages.mjs';

const read = file => readFileSync(new URL(`../src/hosts/firefox/${file}`, import.meta.url), 'utf8');
const css = { pages: read('own-pages.css'), windows: read('own-windows.css') };
const sheet = pageSheet(name => `value(${name})`, css);
const pages = new RegExp(`^${/regexp\("(.+?)"\)/.exec(sheet)[1]}$`);

test('the look is for Firefox\'s own pages by name, wherever in them (issue #186)', () => {
  for (const url of ['about:preferences', 'about:preferences#privacy', 'about:addons', 'about:neterror?e=dnsNotFound&u=https%3A//a.example/']) assert.match(url, pages);
});

test('no page a website can make or read gets it, so the accent stays private', () => {
  for (const url of ['about:blank', 'about:srcdoc', 'about:blank#preferences', 'https://a.example/about:preferences', 'about:preferencesx']) assert.doesNotMatch(url, pages);
});

test('every token the stylesheet reads is handed to it or made in it', () => {
  const known = new Set([...sheet.matchAll(/(--vt-[a-z-]+):/g)].map(m => m[1]));
  for (const [, name] of (css.pages + css.windows).matchAll(/var\((--vt-[a-z-]+)/g)) assert.ok(known.has(name), name);
});

test('the theme that is picked goes along, and without one the computer\'s', () => {
  const scheme = theme => /color-scheme: ([a-z ]+) !important/.exec(pageSheet(() => '', css, theme))[1];
  assert.deepEqual(['light', 'dark', 'auto', undefined].map(scheme), ['light', 'dark', 'light dark', 'light dark']);
});

test('every line wins over the page\'s own styles', () => {
  const lines = (css.pages + css.windows).replace(/\/\*[\s\S]*?\*\//g, '').match(/[a-z-]+:[^;{}]+;/g);
  assert.ok(lines.length > 40);
  for (const line of lines) assert.match(line, /!important;$/);
});
