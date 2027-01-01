import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockHost } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';

function setup() {
  let t = 0;
  const h = createMockHost({ now: () => ++t, platform: 'linux' });
  return { h, m: new TabModel(h.tabs) };
}

test('mirrors host order with pinned first', () => {
  const { h, m } = setup();
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b' });
  h.tabs.pin(b, true);
  assert.deepEqual(m.list().map(t => t.id), [b, a]);
  assert.deepEqual(m.pinned().map(t => t.id), [b]);
  assert.deepEqual(m.unpinned().map(t => t.id), [a]);
});

test('mru puts the active tab first and tracks previous', () => {
  const { h, m } = setup();
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b' });
  const c = h.tabs.open({ url: 'c' });
  h.tabs.activate(a);
  assert.deepEqual(m.mru().map(t => t.id), [a, c, b]);
  assert.equal(m.previous().id, c);
  h.tabs.close(a);
  assert.equal(m.mru()[0].id, c);
  assert.equal(m.active().id, c);
});

test('tabs of another space are kept apart from those on screen', () => {
  let tabs = ['a', 'b', 'c'].map((id, i) => ({ id, url: id, title: id, active: id === 'a', pinned: false, lastAccessed: 9 - i, away: id === 'c' }));
  let tell;
  const m = new TabModel({ list: () => tabs, on: (type, fn) => { if (type === 'activate') tell = fn; return () => {}; } });
  const ids = list => list.map(t => t.id).join('');
  assert.deepEqual([ids(m.list()), ids(m.all()), ids(m.mru()), ids(m.allMru()), m.size, m.indexOf('c')], ['ab', 'abc', 'ab', 'abc', 2, -1]);
  // Over to the other space, where a tab has just been opened behind.
  const diffs = [];
  m.on('change', d => diffs.push(d));
  tabs = [...tabs.map(t => ({ ...t, active: t.id === 'c', away: t.id !== 'c' })), { id: 'd', url: 'd', title: 'd', active: false, pinned: false, away: true }];
  tell({ id: 'c' });
  assert.deepEqual([diffs[0].added, diffs[0].removed], [['c'], ['a', 'b']]);
  assert.deepEqual([ids(m.list()), m.active().id, ids(m.allMru())], ['c', 'c', 'cabd']);
});

test('background tabs join the end of mru', () => {
  const { h, m } = setup();
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b', background: true });
  assert.deepEqual(m.mru().map(t => t.id), [a, b]);
});

test('change events carry keyed diffs', () => {
  const { h, m } = setup();
  const a = h.tabs.open({ url: 'a' });
  const events = [];
  m.on('change', e => events.push(e));
  const b = h.tabs.open({ url: 'b', background: true });
  h.tabs.patch(a, { title: 'Alpha' });
  h.tabs.move(b, 0);
  h.tabs.close(b);
  assert.deepEqual(events[0].added, [b]);
  assert.deepEqual(events[1].changed, [a]);
  assert.equal(events[2].moved, true);
  assert.deepEqual(events[3].removed, [b]);
});

test('tabs from the model are frozen snapshots', () => {
  const { h, m } = setup();
  const a = h.tabs.open({ url: 'a' });
  assert.throws(() => { m.get(a).title = 'x'; });
});

test('model built over existing tabs seeds mru from lastAccessed', () => {
  let t = 0;
  const h = createMockHost({ now: () => ++t, platform: 'linux' });
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b' });
  h.tabs.activate(a);
  const m = new TabModel(h.tabs);
  assert.deepEqual(m.mru().map(x => x.id), [a, b]);
});

test('a single tab update does not re-read every tab', () => {
  const { h } = setup();
  const a = h.tabs.open({ url: 'a' });
  h.tabs.open({ url: 'b', background: true });
  let reads = 0;
  const list = h.tabs.list.bind(h.tabs);
  h.tabs.list = () => { reads++; return list(); };
  const m = new TabModel(h.tabs);
  reads = 0;
  const events = [];
  m.on('change', e => events.push(e));
  h.tabs.patch(a, { title: 'Alpha' });
  assert.equal(reads, 0);
  assert.equal(m.get(a).title, 'Alpha');
  assert.deepEqual(events.map(e => e.changed), [[a]]);
  // An update that changes nothing is not passed on.
  h.tabs.patch(a, { title: 'Alpha' });
  assert.equal(events.length, 1);
  // Pinning can move the tab, so it takes the full path.
  h.tabs.pin(a, true);
  assert.ok(reads > 0);
  assert.equal(m.get(a).pinned, true);
});

test('the active tab leads the mru even when another tab has the same time', () => {
  const h = createMockHost({ now: () => 5, platform: 'linux' });
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b' });
  const m = new TabModel(h.tabs);
  assert.equal(m.mru()[0].id, b);
  assert.equal(m.previous().id, a);
});

test('home stays on the screen until the page it was left for has come', () => {
  const h = createMockHost({ now: () => 5, platform: 'linux' });
  const m = new TabModel(h.tabs);
  const id = h.tabs.open({ url: 'about:newtab' });
  assert.equal(m.showsHome(), true);
  h.tabs.patch(id, { loading: true });
  assert.deepEqual([m.home(), m.showsHome()], [null, true], 'on its way');
  h.tabs.patch(id, { loading: false });
  assert.equal(m.home()?.id, id, 'stopped');
  h.tabs.patch(id, { loading: true });
  h.tabs.patch(id, { url: 'https://a.example/' });
  assert.equal(m.showsHome(), false, 'there, and still loading');
  h.tabs.patch(id, { url: 'about:blank' });
  assert.equal(m.showsHome(), false, 'between two pages');
  const other = h.tabs.open({ url: 'about:blank' });
  h.tabs.patch(other, { loading: true });
  h.tabs.close(other);
  assert.equal(m.showsHome(m.get(other) ?? undefined), false);
});

test('a blank page another page writes into stops being home', () => {
  const page = { id: 'x', url: 'about:blank', title: '', active: true, loading: false, written: false };
  let tell;
  const host = { list: () => [{ ...page }], on: (type, fn) => { if (type === 'update') tell = fn; return () => {}; } };
  const model = new TabModel(host);
  assert.equal(model.home()?.id, 'x');
  let changes = 0;
  model.on('change', () => changes++);
  page.written = true;
  tell({ ...page });
  assert.equal(changes, 1);
  assert.equal(model.home(), null);
});
