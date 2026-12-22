import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaKeys } from '../src/ui/area-keys.mjs';

function setup({ bar = true, aside = false } = {}) {
  const url = {}, tab = {}, page = {}, went = [];
  const doc = Object.assign(new EventTarget(), { activeElement: page, querySelector: () => null });
  const off = areaKeys({
    root: { ownerDocument: doc },
    bar: bar ? { contains: el => el === url } : null,
    dock: { aside, holds: el => el === tab, focus: () => went.push('tabs') },
    go: { bar: () => went.push('bar'), page: () => went.push('page') },
  });
  // Presses F6 with the focus on something, and says where it led: null is left to the browser.
  const press = (at, init) => {
    doc.activeElement = at;
    const left = doc.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'F6', ...init }));
    const to = went.pop() ?? null;
    assert.equal(left, to === null);
    return to;
  };
  return { url, tab, page, press, off };
}

test('F6 goes from the address bar to the tabs and on to the page', () => {
  const { url, tab, page, press } = setup();
  assert.equal(press(page), null);
  assert.equal(press(url), 'tabs');
  assert.equal(press(tab), 'page');
});

test('with Shift it goes back', () => {
  const { url, tab, press } = setup();
  assert.equal(press(tab, { shiftKey: true }), 'bar');
  assert.equal(press(url, { shiftKey: true }), null);
  const none = setup({ bar: false });
  assert.equal(none.press(none.tab, { shiftKey: true }), 'page', 'without an address bar there is only the page');
});

test('other keys, a page that fills the window and a closed window are left alone', () => {
  const { url, press, off } = setup();
  assert.equal(press(url, { key: 'F7' }), null);
  assert.equal(press(url, { ctrlKey: true }), null);
  const filled = setup({ aside: true });
  assert.equal(filled.press(filled.url), null);
  off();
  assert.equal(press(url), null);
});
