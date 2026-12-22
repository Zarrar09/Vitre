// Several tabs picked at once (issue #220).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockTabs } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { grouped } from '../src/ui/menu.mjs';
import { pickedMenu } from '../src/ui/picked-menu.mjs';
import { TabPicks } from '../src/ui/tab-picks.mjs';
import { TileDrop } from '../src/ui/tile-drop.mjs';

const CTRL = { ctrlKey: true }, SHIFT = { shiftKey: true };

function setup(names = ['one', 'two', 'three', 'four', 'five']) {
  const tabs = new MockTabs();
  const ids = names.map(title => tabs.open({ url: `https://${title}.example/`, title, background: true }));
  tabs.activate(ids[0]);
  const model = new TabModel(tabs), picks = new TabPicks(model), unloaded = [];
  const picked = () => model.picked().map(t => t.title).join(' ');
  const items = (more = {}) => grouped(...pickedMenu({ model, tabs, actions: { unload: (...all) => unloaded.push(...all) }, more() {}, ...more })).filter(i => i !== 'separator');
  const press = (label, more) => items(more).find(i => i.label === label).run();
  return { tabs, ids, model, picks, picked, items, press, unloaded, names: () => model.list().map(t => t.title).join(' ') };
}

test('Ctrl picks a tab along with the one in front, and takes it out again', () => {
  const { ids, picks, picked } = setup();
  assert.ok(picks.press(ids[2], CTRL));
  assert.equal(picked(), 'one three');
  picks.press(ids[4], CTRL);
  picks.press(ids[2], CTRL);
  assert.equal(picked(), 'one five');
  picks.press(ids[4], CTRL);
  assert.equal(picked(), '', 'one alone is not several');
});

test('Shift picks all up to a tab, from the last one picked, and Ctrl with it keeps the rest', () => {
  const { ids, picks, picked } = setup();
  picks.press(ids[2], SHIFT);
  assert.equal(picked(), 'one two three');
  picks.press(ids[1], SHIFT);
  assert.equal(picked(), 'one two');
  picks.press(ids[3], CTRL);
  picks.press(ids[4], { ...CTRL, ...SHIFT });
  assert.equal(picked(), 'one two four five');
});

test('a press without a key goes to the tab and gives up what was picked', () => {
  const { tabs, ids, picks, picked } = setup();
  picks.press(ids[2], SHIFT);
  assert.equal(picks.press(ids[1], {}), false);
  assert.equal(picked(), '');
  picks.press(ids[2], CTRL);
  tabs.activate(ids[3]);
  assert.equal(picked(), '', 'so does going to one in another way');
});

test('closing one of them closes all, and closing another only that', () => {
  const { ids, picks, names } = setup();
  picks.press(ids[1], CTRL);
  picks.close(ids[4]);
  assert.equal(names(), 'one two three four');
  picks.close(ids[1]);
  assert.equal(names(), 'three four');
});

test('where a host cannot pick, the keys do nothing special', () => {
  const picks = new TabPicks({ host: {}, picked: () => [], get: () => null });
  assert.equal(picks.press('a', CTRL), false);
});

test('the menu does each thing to all of them, in order', () => {
  const { tabs, ids, picks, model, press, names, unloaded, items } = setup();
  picks.press(ids[2], SHIFT);
  assert.deepEqual(items().map(i => i.label), ['Reload 3 tabs', 'Pin 3 tabs', 'Unload 3 tabs', 'Close 3 tabs', 'Close other tabs']);
  tabs.patch(ids[1], { audible: true });
  press('Mute them');
  assert.ok(model.get(ids[1]).muted && !model.get(ids[0]).muted);
  assert.ok(items().some(i => i.label === 'Unmute them'));
  press('Pin 3 tabs');
  assert.deepEqual(model.pinned().map(t => t.title), ['one', 'two', 'three']);
  press('Unpin 3 tabs');
  assert.equal(names(), 'one two three four five');
  press('Unload 3 tabs');
  assert.deepEqual(unloaded, ids.slice(0, 3));
  press('Close other tabs');
  assert.equal(names(), 'one two three');
});

test('they open side by side when there is room, and move together', () => {
  const { tabs, ids, picks, model, press, items } = setup();
  const split = [], moved = [];
  tabs.split = (id, other) => split.push([id, other]);
  tabs.splitOf = id => ({ ids: [id], layout: 'one', most: 4 });
  tabs.moveToWindow = id => moved.push(id);
  tabs.moveToSpace = (id, space) => moved.push([id, space]);
  picks.press(ids[2], SHIFT);
  press('Open side by side');
  assert.deepEqual(split, [[ids[0], ids[1]], [ids[0], ids[2]]]);
  for (const id of ids) tabs.patch(id, { space: 'home' });
  press('Move 3 tabs to Work', { spaces: { list: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }] } });
  assert.deepEqual(moved, ids.slice(0, 3).map(id => [id, 'work']));
  picks.press(ids[4], SHIFT);
  assert.ok(!items().some(i => i.label === 'Open side by side'), 'five are too many');
  assert.ok(!items().some(i => i.label?.startsWith('Move')), 'and all there are do not leave the window');
  assert.deepEqual(model.othersThan(ids[0]), []);
});

test('a place next to a tab is counted without the one that goes there', () => {
  const { model, ids, tabs } = setup();
  assert.equal(model.indexBeside(ids[0], { before: ids[3] }), 2);
  assert.equal(model.indexBeside(ids[4], { after: ids[1] }), 2);
  tabs.pin(ids[0], true);
  assert.equal(model.indexBeside(ids[1], {}), 1, 'the first of those that are not pinned');
});

test('dropped on the page, they become tiles as far as there is room', () => {
  const on = ['front'], tabs = {
    split: (beside, id) => { on.push(id); return id; }, moveTile() {},
    splitOf: () => ({ ids: on, layout: 'columns', most: 4 }),
  };
  const drop = new TileDrop({ tabs, root: null, content: null, sidebar: null, model: null });
  drop.take({ id: 'b' }, { beside: 'front' }, ['front', 'a', 'b', 'c', 'd'].map(id => ({ id })));
  assert.deepEqual(on, ['front', 'b', 'a', 'c']);
});
