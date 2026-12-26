import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAgain, onlyWith, tabsOf } from '../src/core/comeback.mjs';

const tab = (url, title, more = {}) => ({ entries: [{ url: 'https://before.example/', title: 'Before' }, { url, title }], index: 2, ...more });
const SESSION = {
  version: ['sessionrestore', 1], selectedWindow: 2, session: { recentCrashes: 1 },
  windows: [
    { selected: 3, sidebar: {}, tabs: [tab('https://a.example/', 'A', { image: 'data:image/png;base64,AA' }), tab('https://b.example/', 'B', { pinned: true }), tab('https://c.example/', '')] },
    { selected: 1, tabs: [tab('about:blank', ''), { entries: [] }] },
  ],
};

test('every tab is told by the page it was on', () => {
  const tabs = tabsOf(SESSION);
  assert.deepEqual(tabs.map(t => t.title), ['A', 'B', 'https://c.example/', 'Home', 'Home']);
  assert.deepEqual(tabs.map(t => `${t.window}${t.index}`), ['00', '01', '02', '10', '11']);
  assert.equal(tabs[0].icon, 'data:image/png;base64,AA');
});

test('a tab without a place among its pages is on the last one', () => {
  const [only] = tabsOf({ windows: [{ tabs: [{ entries: [{ url: 'https://x.example/', title: 'X' }, { url: 'https://y.example/', title: 'Y' }] }] }] });
  assert.equal(only.title, 'Y');
});

test('with all of them it is the same session', () => {
  assert.deepEqual(onlyWith(SESSION, tabsOf(SESSION)), SESSION);
});

test('what is left out is gone, and what was in front still is', () => {
  const [a, , c] = tabsOf(SESSION), kept = onlyWith(SESSION, [a, c]);
  assert.equal(kept.windows.length, 1, 'a window with nothing left does not come back');
  assert.deepEqual(kept.windows[0].tabs.map(t => t.entries[1].title), ['A', '']);
  assert.equal(kept.windows[0].selected, 2);
  assert.equal(kept.selectedWindow, 1);
  assert.deepEqual(kept.windows[0].sidebar, {}, 'the rest of the window is as it was');
  assert.equal(SESSION.windows[0].tabs.length, 3, 'and the session itself is not touched');
});

test('without the one in front it is the one before it', () => {
  const [a, b] = tabsOf(SESSION);
  assert.equal(onlyWith(SESSION, [a, b]).windows[0].selected, 2);
  assert.equal(onlyWith(SESSION, [b]).windows[0].selected, 1);
});

test('twice in a row is only soon after the last time', () => {
  const at = (recentCrashes, minutes) => ({ session: { recentCrashes, startTime: 1000, lastUpdate: 1000 + minutes * 60000 } });
  assert.equal(isAgain(at(1, 2)), true);
  assert.equal(isAgain(at(0, 2)), false);
  assert.equal(isAgain(at(1, 300)), false);
  assert.equal(isAgain({}), false);
});

test('a split comes back with the tabs it has left, and one of them alone as a tab', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(name => tab(`https://${name}.example/`, name, { splitViewId: 1 }));
  const session = { windows: [{ tabs: [a, b, c], splitViews: [{ id: 1, numberOfTabs: 3 }] }] };
  const left = kept => { const [win] = onlyWith(session, kept).windows; return [win.tabs.map(t => t.splitViewId), win.splitViews]; };
  const all = tabsOf(session);
  assert.deepEqual(left(all), [[1, 1, 1], [{ id: 1, numberOfTabs: 3 }]]);
  assert.deepEqual(left(all.slice(1)), [[1, 1], [{ id: 1, numberOfTabs: 2 }]]);
  assert.deepEqual(left(all.slice(2)), [[undefined], []]);
});
