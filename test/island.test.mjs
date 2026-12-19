import { test } from 'node:test';
import assert from 'node:assert/strict';
import { islandState, islandClock } from '../src/ui/island.mjs';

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
  assert.equal(islandState({ tabs, download: { active: 0, progress: null, done: true } }).kind, 'done');
  assert.equal(islandState({ tabs, saved: true }).kind, 'saved', 'a page just bookmarked');
  assert.equal(islandState({ tabs, saved: true, hovered: true }).kind, 'peek', 'but not over the open column');
  assert.equal(islandState({ tabs, download: { active: 0, progress: null, done: false } }).kind, 'playing');
});

test('hovering shows the tabs, pinned first, with the current one always there', () => {
  const tabs = [tab('a'), tab('p', { pinned: true }), ...Array.from({ length: 14 }, (_, i) => tab(`t${i}`)), tab('z', { active: true })];
  const s = islandState({ tabs, hovered: true });
  assert.equal(s.kind, 'peek');
  assert.equal(s.tabs.length, 12);
  assert.equal(s.tabs[0].id, 'p');
  assert.ok(s.tabs.some(t => t.id === 'z'), 'the current tab is shown');
  assert.equal(s.activeId, 'z');
  assert.deepEqual(s.playing, []);
});

test('the hover column has sections: notch tabs, the others, then what plays (issue #115)', () => {
  const tabs = [tab('a'), tab('n2', { notch: 20 }), tab('b', { audible: true }), tab('n1', { notch: 10, audible: true }), tab('c', { active: true }), tab('d')];
  const s = islandState({ tabs, hovered: true, played: ['d'] });
  assert.deepEqual(s.pinned.map(t => t.id), ['n1', 'n2'], 'notch tabs in the order they were pinned, a playing one staying there');
  assert.deepEqual(s.playing.map(t => t.id), ['d', 'b'], 'a paused tab keeps its place, the newest sound last');
  assert.deepEqual(s.tabs.map(t => t.id), ['a', 'c'], 'no tab twice');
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
  const tabs = Array.from({ length: 10 }, (_, i) => tab(`t${i}`, { active: i === 9 }));
  const s = islandState({ tabs, hovered: true, widgets: ['timer', 'clock'], maxTabs: 4 });
  assert.deepEqual(s.widgets, ['timer', 'clock']);
  assert.equal(s.tabs.length, 4);
  assert.equal(s.tabs.at(-1).id, 't9', 'the current tab still shows');
});

test('a muted tab does not grow the resting island', () => {
  assert.equal(islandState({ tabs: [tab('a', { audible: true, muted: true }), tab('b', { active: true })] }).kind, 'rest');
});

test('a finished timer stays in view under the pointer, so a click can dismiss it (issue #130)', () => {
  const tabs = [tab('a', { active: true, audible: true })];
  const s = islandState({ tabs, hovered: true, activity: { kind: 'alarm', length: 60000 }, download: { active: 1, progress: 0.2, done: false } });
  assert.deepEqual(s, { kind: 'alarm', length: 60000 });
});
