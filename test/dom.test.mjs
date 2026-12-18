import { test } from 'node:test';
import assert from 'node:assert/strict';
import { letterIcon } from '../src/ui/dom.mjs';

const decode = src => decodeURIComponent(src.slice('data:image/svg+xml,'.length));

test('letter icons use the host, are stable, and escape markup', () => {
  const a = letterIcon({ url: 'https://www.example.com/x', title: 'Whatever' });
  assert.match(decode(a), />E<\/text>/);
  assert.equal(letterIcon({ url: 'https://example.com/other', title: 'Other' }), a, 'same host, same icon');
  const home = decode(letterIcon({ url: 'about:newtab', title: 'New Tab' }));
  assert.ok(!home.includes('<text') && home.includes('<path'), 'a start page is home: the search glyph, not a letter');
  assert.equal(letterIcon({ url: 'about:blank', title: 'x' }), letterIcon({ url: 'about:home', title: 'y' }));
  assert.match(decode(letterIcon({ url: 'about:robots', title: '&&' })), />\?<\/text>/);
  assert.match(decode(letterIcon({ url: 'https://école.fr/', title: 'École' })), />É<\/text>/);
});

test('h sets custom properties from a style object', async () => {
  const { h } = await import('../src/ui/dom.mjs');
  const set = new Map();
  const el = { style: { setProperty: (k, v) => set.set(k, v) }, setAttribute() {}, append() {} };
  const prev = globalThis.document;
  globalThis.document = { createElementNS: () => el, createTextNode: t => t };
  try {
    h('span', { style: { '--pv-r': '5px', color: 'red' } });
  } finally {
    globalThis.document = prev;
  }
  assert.equal(set.get('--pv-r'), '5px', 'assigning a custom property to the style object does nothing, so setProperty');
  assert.equal(el.style.color, 'red');
});
