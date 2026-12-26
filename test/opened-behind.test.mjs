import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockTabs } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { OpenedBehind } from '../src/core/opened-behind.mjs';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = new MockTabs();
  const front = host.open({ url: 'https://a.example/' });
  const opened = new OpenedBehind(new TabModel(host)), told = [];
  opened.on('open', ids => told.push(ids));
  return { host, front, opened, told, settle: () => t.mock.timers.tick(1000) };
}

test('a tab that was in front for a moment is not told of when another takes its place', t => {
  const { host, told, settle } = setup(t);
  host.open({ url: 'https://b.example/' });
  host.open({ url: 'https://c.example/' });
  settle();
  assert.deepEqual(told, []);
});

test('a tab opened behind the page is told of, once', t => {
  const { host, told, settle } = setup(t);
  const id = host.open({ url: 'https://b.example/', background: true });
  assert.deepEqual(told, [], 'not before it is known to stay there');
  settle();
  host.patch(id, { title: 'B' });
  settle();
  assert.deepEqual(told, [[id]]);
});

test('several at once are told together, in their order', t => {
  const { host, told, settle } = setup(t);
  const ids = ['b', 'c', 'd'].map(name => host.open({ url: `https://${name}.example/`, background: true }));
  settle();
  assert.deepEqual(told, [ids]);
});

test('not one that comes to the front, waits to be loaded, is beside the page or is gone', t => {
  const { host, told, settle } = setup(t);
  const open = () => host.open({ url: 'https://b.example/', background: true });
  host.open({ url: 'https://c.example/' });
  settle();
  host.activate(open());
  host.patch(open(), { discarded: true });
  host.patch(open(), { beside: true });
  host.close(open());
  settle();
  assert.deepEqual(told, []);
});

test('not one that comes with its space', t => {
  const { host, told, settle } = setup(t);
  const id = host.open({ url: 'https://b.example/', background: true });
  host.patch(id, { away: true });
  settle();
  host.patch(id, { away: false });
  settle();
  assert.deepEqual(told, []);
});

test('one whose first sign is an update, as in Firefox, is told of too', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tabs = [{ id: 'a', active: true }], heard = {}, told = [];
  const model = new TabModel({ list: () => tabs, on: (type, fn) => { heard[type] = fn; return () => {}; } });
  new OpenedBehind(model).on('open', ids => told.push(ids));
  tabs.push({ id: 'b' });
  heard.update(tabs[1]);
  heard.open(tabs[1]);
  t.mock.timers.tick(1000);
  assert.deepEqual(told, [['b']]);
});

test('nothing is told after it was let go', t => {
  const { host, opened, told, settle } = setup(t);
  host.open({ url: 'https://b.example/', background: true });
  opened.dispose();
  settle();
  assert.deepEqual(told, []);
});
