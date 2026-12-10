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
