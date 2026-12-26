import { test } from 'node:test';
import assert from 'node:assert/strict';
import { islandState, tabsThatFit } from '../src/core/island-state.mjs';
import { islandClock } from '../src/ui/island-parts.mjs';
import { ISLAND_STATES } from '../src/ui/island-states.mjs';

const tab = (id, fields = {}) => ({ id, url: `https://${id}.example/`, title: id, icon: '', pinned: false, active: false, loading: false, audible: false, ...fields });

test('at rest the island is a line, and a loading page fills it', () => {
  assert.equal(islandState({ tabs: [tab('a', { active: true })] }).kind, 'rest');
  assert.equal(islandState({ tabs: [tab('a', { active: true, loading: true })] }).kind, 'loading');
  assert.equal(islandState({ tabs: [tab('a', { active: true }), tab('b', { loading: true })] }).kind, 'rest', 'only the current page');
});

test('sound from any tab grows it, the current tab first', () => {
  const s = islandState({ tabs: [tab('a', { audible: true }), tab('b', { active: true, audible: true })] });
  assert.equal(s.kind, 'playing');
  assert.equal(s.playing.id, 'b');
  assert.equal(islandState({ tabs: [tab('a', { audible: true }), tab('b', { active: true, loading: true })] }).playing.id, 'a', 'sound outranks loading');
});

test('a download shows its progress, then a tick, ahead of sound', () => {
  const tabs = [tab('a', { active: true, audible: true })];
  assert.deepEqual(islandState({ tabs, download: { active: 1, progress: 0.64, done: false } }), { kind: 'download', progress: 0.64 });
  assert.equal(islandState({ tabs, fresh: true }).fresh, true, 'a finished file shows beside the sound');
  assert.equal(islandState({ tabs: [tab('a', { active: true })], fresh: true }).kind, 'done', 'and by itself until it is looked at');
  assert.equal(islandState({ tabs, note: { kind: 'saved' } }).kind, 'saved', 'a page just bookmarked');
  assert.equal(islandState({ tabs, note: { kind: 'saved' }, hovered: true }).kind, 'peek', 'but not over the open column');
  assert.deepEqual(islandState({ tabs, note: { kind: 'zoom', percent: 120 }, hovered: true }), { kind: 'zoom', percent: 120 }, 'a zoom stays, to be clicked (issue #216)');
  assert.equal(islandState({ tabs, download: { active: 0, progress: null, done: false } }).kind, 'playing');
});

test('hovering shows the pinned tabs, and which one is current', () => {
  const tabs = [tab('a'), tab('n', { notch: 10 }), tab('z', { active: true })];
  const s = islandState({ tabs, hovered: true });
  assert.equal(s.kind, 'peek');
  assert.deepEqual(s.pinned.map(t => t.id), ['n']);
  assert.equal(s.pinnable.id, 'z');
  assert.equal(s.activeId, 'z');
  assert.deepEqual(s.playing, []);
});

test('the hover column has sections: notch tabs, then what plays (issue #115)', () => {
  const tabs = [tab('a'), tab('n2', { notch: 20 }), tab('b', { audible: true }), tab('n1', { notch: 10, audible: true }), tab('c', { active: true }), tab('d')];
  const s = islandState({ tabs, hovered: true, played: ['d'] });
  assert.deepEqual(s.pinned.map(t => t.id), ['n1', 'n2'], 'notch tabs in the order they were pinned, a playing one staying there');
  assert.deepEqual(s.playing.map(t => t.id), ['d', 'b'], 'a paused tab keeps its place, the newest sound last');
});

test('more than one tab playing: the island shows the current or latest, with a count', () => {
  const s = islandState({ tabs: [tab('a', { audible: true }), tab('b', { audible: true }), tab('c', { active: true })] });
  assert.equal(s.kind, 'playing');
  assert.equal(s.playing.id, 'b');
  assert.equal(s.count, 2);
});

test('the resting timer reads as a clock', () => {
  assert.equal(islandClock(272000), '4:32');
  assert.equal(islandClock(59001), '1:00', 'a second just started counts as whole, as the timer card does');
  assert.equal(islandClock(9000), '0:09');
  assert.equal(islandClock(65 * 60000), '1:05h');
  assert.equal(islandClock(-5), '0:00');
});

test('activity shows the activity but not the tabs, and line shows nothing', () => {
  const tabs = [tab('a', { active: true, audible: true })];
  assert.equal(islandState({ tabs, mode: 'activity', hovered: true }).kind, 'playing');
  assert.equal(islandState({ tabs, mode: 'line', hovered: true }).kind, 'rest');
  assert.equal(islandState({ tabs, mode: 'line', download: { active: 1, progress: 0.5 } }).kind, 'rest');
});

test('a running timer or stopwatch shows on the island, after downloads and before sound', () => {
  const tabs = [tab('a', { active: true, audible: true })];
  const timer = { kind: 'timer', remaining: 60000, length: 300000 };
  assert.deepEqual(islandState({ tabs, activity: timer }), { kind: 'timer', remaining: 60000, length: 300000 });
  assert.equal(islandState({ tabs, activity: { kind: 'stopwatch', elapsed: 5000 } }).kind, 'stopwatch');
  assert.equal(islandState({ tabs, activity: { kind: 'alarm' } }).kind, 'alarm');
  assert.equal(islandState({ tabs, activity: timer, download: { active: 1, progress: 0.5 } }).kind, 'download');
  assert.equal(islandState({ tabs, activity: timer, mode: 'activity' }).kind, 'timer', 'activity mode shows tools too');
  assert.equal(islandState({ tabs, activity: timer, mode: 'line' }).kind, 'rest');
});

test('the hover column carries the chosen widgets, and fewer tabs when the window is short', () => {
  const tabs = Array.from({ length: 10 }, (_, i) => tab(`t${i}`, { notch: i + 1 }));
  const s = islandState({ tabs, hovered: true, widgets: ['timer', 'clock'], maxTabs: 4 });
  assert.deepEqual(s.widgets, ['timer', 'clock']);
  assert.equal(s.pinned.length, 4);
});

test('a muted tab does not grow the resting island', () => {
  assert.equal(islandState({ tabs: [tab('a', { audible: true, muted: true }), tab('b', { active: true })] }).kind, 'rest');
});

test('a finished timer stays in view under the pointer, so a click can dismiss it (issue #130)', () => {
  const tabs = [tab('a', { active: true, audible: true })];
  const s = islandState({ tabs, hovered: true, activity: { kind: 'alarm', length: 60000 }, download: { active: 1, progress: 0.2, done: false } });
  assert.deepEqual(s, { kind: 'alarm', length: 60000 });
});

test('a tab that was opened behind the page shows until somebody goes there (issue #245)', () => {
  const [a, b, c] = [tab('a', { active: true }), tab('b'), tab('c')], note = { kind: 'opened', ids: ['b', 'c'] };
  assert.deepEqual(islandState({ tabs: [a, b, c], note }), { kind: 'opened', tab: c, count: 2 }, 'the last one, with how many there are');
  assert.equal(islandState({ tabs: [a, b, c], note, hovered: true }).kind, 'opened', 'it stays, to be clicked');
  assert.equal(islandState({ tabs: [a, b], note }).tab, b, 'without one that was closed');
  assert.equal(islandState({ tabs: [{ ...b, active: true }], note }).kind, 'rest', 'nor the one in front');
});

test('every state has a look of its own (issue #113)', () => {
  const active = tab('a', { active: true });
  const kinds = [
    islandState({ tabs: [active] }), islandState({ tabs: [tab('a', { active: true, loading: true })] }),
    islandState({ tabs: [tab('a', { audible: true })] }), islandState({ tabs: [active], download: { active: 1, progress: 0.5 } }),
    islandState({ tabs: [active], fresh: true }), ...['saved', 'copied', 'zoom'].map(kind => islandState({ tabs: [active], note: { kind } })),
    islandState({ tabs: [active, tab('b')], note: { kind: 'opened', ids: ['b'] } }),
    ...['alarm', 'timer', 'stopwatch'].map(kind => islandState({ tabs: [active], activity: { kind, remaining: 1000, elapsed: 1000, length: 2000 } })),
  ].map(s => s.kind);
  assert.deepEqual(kinds.toSorted(), Object.keys(ISLAND_STATES).toSorted(), 'and none that no rule leads to');
  for (const state of Object.values(ISLAND_STATES)) assert.ok(state.parts && state.title);
});

test('the open column has as many tabs as fit beside its widgets', () => {
  assert.equal(tabsThatFit(1000, 0), 12, 'no more than are easy to look through');
  assert.equal(tabsThatFit(700, 5), 5);
  assert.equal(tabsThatFit(300, 5), 3, 'and never fewer than three');
});
