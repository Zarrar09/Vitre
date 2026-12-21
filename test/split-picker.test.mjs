import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitChoices, askingPlace } from '../src/ui/split-picker.mjs';
import { isProtected } from '../src/core/unload.mjs';

const tabs = [
  { id: 'a', title: 'Mail', url: 'https://mail.example/', lastAccessed: 30 },
  { id: 'b', title: 'Maps', url: 'https://maps.example/', lastAccessed: 10 },
  { id: 'c', title: 'Notes', url: 'https://notes.example/', lastAccessed: 20 },
];

test('a split offers the tabs that are not on screen, the one used last first (issue #49)', () => {
  assert.deepEqual(splitChoices(tabs, ['a']).map(t => t.id), ['c', 'b']);
  assert.deepEqual(splitChoices(tabs, ['a', 'c']).map(t => t.id), ['b']);
});

test('typing narrows them, and never offers a page that is already on screen', () => {
  assert.deepEqual(splitChoices(tabs, ['a'], 'ma').map(t => t.id), ['b']);
  assert.deepEqual(splitChoices(tabs, ['a'], 'zzz'), []);
});

test('it asks in the place the new tile takes, and in the active one when every place is taken', () => {
  assert.equal(askingPlace({ count: 1, index: 0, stacked: false, most: 4 }).asking, 1);
  assert.equal(askingPlace({ count: 3, index: 0, stacked: false, most: 4 }).cells.length, 4);
  assert.equal(askingPlace({ count: 4, index: 2, stacked: false, most: 4 }).asking, 2);
  assert.equal(askingPlace({ count: 2, index: 0, stacked: false, most: 2 }).asking, 0);
});

test('a tab on screen beside the active one is not unloaded', () => {
  assert.ok(isProtected({ beside: true }));
});
