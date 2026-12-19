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

test('sections leave room for the current tab when the window is short', () => {
  const tabs = [tab('n', { notch: 1 }), ...Array.from({ length: 8 }, (_, i) => tab(`t${i}`)), tab('cur', { active: true })];
  const s = notchSections(tabs, { max: 4 });
  assert.equal(s.tabs.length, 3, 'the notch tab takes one of the four');
  assert.ok(s.tabs.some(t => t.id === 'cur'));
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
