import { test } from 'node:test';
import assert from 'node:assert/strict';
import { islandState } from '../src/ui/island.mjs';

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
  assert.equal(islandState({ tabs, download: { active: 0, progress: null, done: false } }).kind, 'playing');
});

test('hovering shows the tabs, pinned first, with the current one always there', () => {
  const tabs = [tab('a'), tab('p', { pinned: true }), ...Array.from({ length: 14 }, (_, i) => tab(`t${i}`)), tab('z', { active: true, audible: true })];
  const s = islandState({ tabs, hovered: true });
  assert.equal(s.kind, 'peek');
  assert.equal(s.tabs.length, 12);
  assert.equal(s.tabs[0].id, 'p');
  assert.ok(s.tabs.some(t => t.id === 'z'), 'the current tab is shown');
  assert.equal(s.activeId, 'z');
  assert.equal(s.playing.id, 'z');
});

test('activity shows the activity but not the tabs, and line shows nothing', () => {
  const tabs = [tab('a', { active: true, audible: true })];
  assert.equal(islandState({ tabs, mode: 'activity', hovered: true }).kind, 'playing');
  assert.equal(islandState({ tabs, mode: 'line', hovered: true }).kind, 'rest');
  assert.equal(islandState({ tabs, mode: 'line', download: { active: 1, progress: 0.5 } }).kind, 'rest');
});
