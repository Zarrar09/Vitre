import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAR_ITEMS, DEFAULT_ITEMS, moveItem, readItems, sidesOf, toggleItem, writeItems } from '../src/core/top-bar.mjs';
import { TOP_BAR_ITEMS } from '../src/ui/top-bar-items.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { validate } from '../src/core/settings.mjs';

const ALL = Object.keys(BAR_ITEMS);
const names = items => items.map(i => i.name);

test('every item has a name for the settings and something that makes it', () => {
  assert.deepEqual(Object.keys(TOP_BAR_ITEMS).sort(), [...ALL].sort());
});

test('the text it starts with names every item, and reads and writes the same', () => {
  const items = readItems(DEFAULT_ITEMS);
  assert.deepEqual(names(items).sort(), [...ALL].sort());
  assert.equal(writeItems(items), DEFAULT_ITEMS);
  assert.ok(validate(SCHEMA['layout.topBarItems'], DEFAULT_ITEMS).ok);
});

test('text that is wrong, old or empty still gives every item once', () => {
  for (const text of ['', 'clock', 'clock clock -clock', 'nothing constructor clock', '  - -- title']) {
    assert.deepEqual(names(readItems(text)).sort(), [...ALL].sort(), text);
  }
  assert.deepEqual(readItems('clock -title')[0], { name: 'clock', shown: true });
  // One that a later Vitre adds is off for whoever has a bar already.
  assert.ok(readItems('clock').filter(i => i.name !== 'clock').every(i => !i.shown));
});

test('an item goes on and off without losing its place', () => {
  const off = toggleItem(readItems(DEFAULT_ITEMS), 'clock');
  assert.ok(!off.find(i => i.name === 'clock').shown);
  assert.equal(writeItems(toggleItem(off, 'clock')), DEFAULT_ITEMS);
});

test('an item moves to its new place, and not past either end', () => {
  const items = readItems(DEFAULT_ITEMS), last = items.length - 1;
  assert.equal(names(moveItem(items, 'clock', 0))[0], 'clock');
  assert.equal(names(moveItem(items, 'spaces', 3))[3], 'spaces');
  assert.equal(names(moveItem(items, 'spaces', -1))[0], 'spaces');
  assert.equal(names(moveItem(items, 'window', last + 1))[last], 'window');
  assert.equal(moveItem(items, 'clock', 0).length, items.length);
});

test('the title is the middle, also while it is not shown', () => {
  assert.deepEqual(sidesOf(readItems(DEFAULT_ITEMS)), { left: ['spaces', 'navigate'], middle: ['title'], right: ['count', 'clock', 'window'] });
  assert.deepEqual(sidesOf(readItems('clock -title window')), { left: ['clock'], middle: [], right: ['window'] });
});
