import test from 'node:test';
import assert from 'node:assert/strict';
import { FirefoxClosedTabs } from '../src/hosts/firefox/closed-tabs.mjs';

const entry = (url, title) => ({ url, title });

function fakeWindow({ tabs = [], windows = [] } = {}) {
  const asked = [], observers = new Set();
  return {
    asked, observers,
    SessionStore: {
      getClosedTabData: () => tabs,
      getClosedWindowData: () => windows,
      undoCloseById: (...args) => asked.push(['undo', ...args.slice(0, 2)]),
      forgetClosedTabById: (id, options) => asked.push(['tab', id, options.includePrivate]),
      forgetClosedWindowById: id => asked.push(['window', id]),
    },
    Services: { obs: { addObserver: fn => observers.add(fn), removeObserver: fn => observers.delete(fn) } },
  };
}

const TABS = [
  { closedId: 1, closedAt: 10, title: 'Two', state: { index: 2, entries: [entry('https://a.example/1', 'One'), entry('https://a.example/2', 'Two'), entry('https://a.example/3', 'Three')] } },
  { closedId: 2, closedAt: 30, title: '', state: { entries: [entry('https://b.example/', 'B')] } },
  { closedId: 3, closedAt: 40, title: 'Nothing', state: { entries: [] } },
];
const WINDOWS = [{ closedId: 9, closedAt: 20, title: 'W', selected: 2, tabs: [{ entries: [entry('https://c.example/', 'C')] }, { entries: [entry('https://d.example/', 'D')] }] }];

test('tabs and windows that were closed, newest first, each with the page it was on', () => {
  const closed = new FirefoxClosedTabs(fakeWindow({ tabs: TABS, windows: WINDOWS }));
  assert.deepEqual(closed.recent().map(({ id, pages }) => [id, pages.map(p => p.title)]), [[2, ['B']], [9, ['D', 'C']], [1, ['Two']]]);
  assert.equal(closed.recent()[2].pages[0].url, 'https://a.example/2');
});

test('each is brought back or forgotten as what it is', () => {
  const win = fakeWindow({ tabs: TABS, windows: WINDOWS }), closed = new FirefoxClosedTabs(win);
  closed.reopen(9);
  closed.forget(9);
  closed.forget(1);
  assert.deepEqual(win.asked, [['undo', 9, false], ['window', 9], ['tab', 1, false]]);
});

test('a private window knows nothing of closed windows', () => {
  const win = fakeWindow({ tabs: TABS.slice(0, 1), windows: WINDOWS }), closed = new FirefoxClosedTabs(win, { isPrivate: true });
  assert.deepEqual(closed.recent().map(i => i.id), [1]);
  closed.forgetAll();
  assert.deepEqual(win.asked, [['tab', 1, true]]);
});

test('the browser is only listened to once someone asks, and not after the window is gone', () => {
  const win = fakeWindow(), closed = new FirefoxClosedTabs(win);
  closed.dispose();
  assert.equal(win.observers.size, 0);
  let heard = 0;
  closed.on('change', () => { heard++; });
  for (const fn of win.observers) fn();
  assert.equal(heard, 1);
  closed.dispose();
  assert.equal(win.observers.size, 0);
});
