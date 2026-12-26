import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TabMark } from '../src/hosts/firefox/tab-mark.mjs';

function setup() {
  const saved = new Map(), tabs = ['a', 'b'].map(name => ({ name, closing: false }));
  for (const tab of tabs) saved.set(tab, {});
  const container = new EventTarget();
  const win = {
    gBrowser: { tabs, tabContainer: container },
    SessionStore: {
      getCustomTabValue: (tab, key) => saved.get(tab)[key] ?? '',
      setCustomTabValue: (tab, key, value) => { saved.get(tab)[key] = value; },
      deleteCustomTabValue: (tab, key) => { delete saved.get(tab)[key]; },
    },
  };
  const restore = (tab, values) => {
    saved.set(tab, { ...values });
    if (!tabs.includes(tab)) tabs.push(tab);
    const e = new Event('SSTabRestoring');
    Object.defineProperty(e, 'target', { value: tab });
    container.dispatchEvent(e);
  };
  return { win, tabs, saved, restore };
}

test('a mark says when it was made and what came with it, and no two are the same', () => {
  const { win, tabs: [a, b] } = setup(), mark = new TabMark(win, 'key');
  assert.equal(mark.since(a), 0);
  mark.put(a);
  mark.put(b, 3);
  assert.ok(mark.since(a) > 0 && mark.since(b) > mark.since(a));
  assert.deepEqual([mark.detail(a), mark.detail(b)], ['', '3']);
  mark.drop(b);
  assert.equal(mark.since(b), 0);
});

test('a copy of a tab does not keep its mark, a tab of the last session does (issue #298)', () => {
  const { win, tabs, saved, restore } = setup(), [a] = tabs, mark = new TabMark(win, 'key');
  mark.put(a);
  const copy = { name: 'copy', closing: false }, came = { name: 'came', closing: false };
  restore(copy, saved.get(a));
  assert.equal(mark.since(copy), 0);
  assert.ok(mark.since(a) > 0);
  restore(came, { key: '1234' });
  assert.equal(mark.since(came), 1234);
  // A closed tab that comes back is the same tab.
  a.closing = true;
  restore(copy, saved.get(a));
  assert.ok(mark.since(copy) > 0);
});

test('a mark can be dated, and keeps what was put with it', () => {
  const { win, tabs: [a] } = setup(), mark = new TabMark(win, 'key');
  mark.put(a, 3);
  mark.date(a, 1234);
  assert.equal(mark.since(a), 1234);
  assert.equal(mark.detail(a), '3');
});
