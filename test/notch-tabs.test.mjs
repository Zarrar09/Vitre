import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notchTabs, switchOrder, notchSections } from '../src/core/notch-tabs.mjs';
import { MockTabs } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';

const tab = (id, fields = {}) => ({ id, url: `https://${id}.example/`, title: id, pinned: false, active: false, audible: false, notch: 0, ...fields });

test('notch tabs come in the order they were pinned', () => {
  assert.deepEqual(notchTabs([tab('a', { notch: 30 }), tab('b'), tab('c', { notch: 10 })]).map(t => t.id), ['c', 'a']);
});

test('Ctrl+Tab keeps the quick switch back, then offers the notch tabs, then the rest', () => {
  const mru = [tab('cur'), tab('prev'), tab('x'), tab('n2', { notch: 2 }), tab('y'), tab('n1', { notch: 1 })];
  assert.deepEqual(switchOrder(mru), ['cur', 'prev', 'n1', 'n2', 'x', 'y']);
  const prevIsNotch = [tab('cur'), tab('n1', { notch: 1 }), tab('x')];
  assert.deepEqual(switchOrder(prevIsNotch), ['cur', 'n1', 'x'], 'no tab twice');
  assert.deepEqual(switchOrder([tab('only', { notch: 1 })]), ['only']);
});

test('the notch holds the pinned tabs and not the others, which are in the sidebar (issue #146)', () => {
  const tabs = [tab('a'), tab('n2', { notch: 2 }), tab('p', { pinned: true }), tab('n1', { notch: 1 }), tab('cur', { active: true })];
  const s = notchSections(tabs);
  assert.deepEqual(s.pinned.map(t => t.id), ['n1', 'n2']);
  assert.deepEqual(s.playing, []);
  assert.deepEqual(Object.keys(s).sort(), ['pinnable', 'pinned', 'playing', 'using']);
});

test('the current tab can be pinned while it is a page that is not pinned yet', () => {
  assert.equal(notchSections([tab('cur', { active: true })]).pinnable.id, 'cur');
  assert.equal(notchSections([tab('cur', { active: true, audible: true })]).pinnable.id, 'cur', 'also while it plays');
  assert.equal(notchSections([tab('cur', { active: true, notch: 5 })]).pinnable, null);
  assert.equal(notchSections([tab('cur', { active: true, url: 'about:home' })]).pinnable, null);
  assert.equal(notchSections([tab('a')]).pinnable, null);
});

test('a short window shows the tabs pinned first, with room for what plays', () => {
  const tabs = [...Array.from({ length: 8 }, (_, i) => tab(`n${i}`, { notch: i + 1 })), tab('s', { audible: true })];
  assert.deepEqual(notchSections(tabs, { max: 4 }).pinned.map(t => t.id), ['n0', 'n1', 'n2']);
});

test('a tab pinned to the notch is in the model, and pinning again takes it off', () => {
  let now = 1000;
  const host = new MockTabs({ now: () => now });
  const a = host.open({ url: 'https://a.example/' });
  const model = new TabModel(host);
  let changes = 0;
  model.on('change', () => changes++);
  now = 2000;
  host.setNotch(a, true);
  assert.equal(model.get(a).notch, 2000);
  assert.equal(changes, 1);
  host.setNotch(a, true);
  assert.equal(changes, 1, 'pinning a pinned tab changes nothing');
  host.setNotch(a, false);
  assert.equal(model.get(a).notch, 0);
});

test('a notch tab goes before another or to the end, and the others keep their order (issue #316)', () => {
  let now = 0;
  const host = new MockTabs({ now: () => now += 10 });
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(name => host.open({ url: `https://${name}.example/` }));
  for (const id of [a, b, c]) host.setNotch(id, true);
  const order = () => notchTabs(host.list()).map(t => t.id);
  host.placeInNotch(c, a);
  assert.deepEqual(order(), [c, a, b]);
  host.placeInNotch(c, null);
  assert.deepEqual(order(), [a, b, c]);
  host.placeInNotch(d, b);
  assert.deepEqual(order(), [a, d, b, c], 'one that was not there is pinned where it is put');
  const values = notchTabs(host.list()).map(t => t.notch);
  assert.equal(new Set(values).size, 4, 'no two have the same');
  let changes = 0;
  host.on('update', () => changes++);
  host.placeInNotch(d, b);
  host.placeInNotch(d, d);
  host.placeInNotch('gone', a);
  assert.equal(changes, 0, 'where it is already, nothing changes');
});
