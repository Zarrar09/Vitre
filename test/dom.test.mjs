import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointerIn, setAttr, setHidden } from '../src/ui/dom.mjs';
import { letterIcon } from '../src/ui/letter-icon.mjs';

const decode = src => decodeURIComponent(src.slice('data:image/svg+xml,'.length));

test('letter icons use the host, are stable, and escape markup', () => {
  const a = letterIcon({ url: 'https://www.example.com/x', title: 'Whatever' });
  assert.match(decode(a), />E<\/text>/);
  assert.equal(letterIcon({ url: 'https://example.com/other', title: 'Other' }), a, 'same host, same icon');
  assert.match(decode(letterIcon({ url: 'https://en.wikipedia.org/wiki/Glass', title: 'Glass' })), />W<\/text>/, 'the letter of the site, not of its English part');
  const home = decode(letterIcon({ url: 'about:newtab', title: 'New Tab' }));
  assert.ok(!home.includes('<text') && home.includes('<path'), 'a start page is home: the search glyph, not a letter');
  assert.equal(letterIcon({ url: 'about:blank', title: 'x' }), letterIcon({ url: 'about:home', title: 'y' }));
  const nameless = letterIcon({ url: 'data:text/html,x', title: '&&' });
  assert.ok(!decode(nameless).includes('<text') && nameless !== letterIcon({ url: 'about:blank' }), 'without a letter: a globe, not a question mark');
  assert.match(decode(letterIcon({ url: 'about:blank', title: 'Receipt', written: true })), />R<\/text>/, 'a blank page another page filled is not home');
  assert.match(decode(letterIcon({ url: 'https://école.fr/', title: 'École' })), />É<\/text>/);
});

test('an attribute is written only when that changes something', () => {
  const has = new Map(), wrote = [];
  const el = {
    getAttribute: name => has.get(name) ?? null,
    setAttribute: (name, value) => { has.set(name, value); wrote.push(`${name}=${value}`); },
    removeAttribute: name => { has.delete(name); wrote.push(`-${name}`); },
  };
  for (const value of ['a', 'a', 'b', null, null]) setAttr(el, 'title', value);
  for (const hidden of [false, true, true, false]) setHidden(el, hidden);
  assert.deepEqual(wrote, ['title=a', 'title=b', '-title', 'hidden=', '-hidden']);
});

test('a pointer over one of the browser\'s own pages is placed in the window', () => {
  const win = { devicePixelRatio: 2, mozInnerScreenX: 100, mozInnerScreenY: 50 };
  assert.deepEqual(pointerIn(win, { view: win, clientX: 7, clientY: 9 }), { x: 7, y: 9 });
  assert.deepEqual(pointerIn(win, { clientX: 7, clientY: 9 }), { x: 7, y: 9 }, 'an event made by a script');
  const page = { devicePixelRatio: 2 };
  assert.deepEqual(pointerIn(win, { view: page, clientX: 4, clientY: 10, screenX: 804, screenY: 160 }), { x: 704, y: 110 });
  const zoomed = { devicePixelRatio: 4 };
  assert.deepEqual(pointerIn(win, { view: zoomed, clientX: 2, clientY: 5, screenX: 402, screenY: 80 }), { x: 704, y: 110 }, 'the same place in a page at 200%');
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
