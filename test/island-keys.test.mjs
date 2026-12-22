import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IslandKeys } from '../src/ui/island-keys.mjs';

// A stand-in for an element, as far as the keys look at one.
function thing(dataset = {}, title = dataset.act ?? '') {
  const attributes = new Map(), classes = new Set();
  return Object.assign(new EventTarget(), {
    dataset, title, id: '', classes,
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name),
    get: name => attributes.get(name) ?? null,
  });
}

function setup(items = [thing({ act: 'pin', tab: '1' }), thing({ act: 'new' }), thing({ act: 'widget', widget: 'timer' })]) {
  const notch = thing(), did = [], column = { items, opens: true, open: false };
  const keys = new IslandKeys(notch, {
    show: () => { column.open = column.opens; },
    fold: () => { column.open = false; },
    items: () => (column.open ? column.items : []),
    press: item => did.push(['press', item]),
    menu: item => did.push(['menu', item]),
  });
  // True when the key was used.
  const press = (key, init) => !notch.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, ...init }));
  const at = () => column.items.findIndex(el => el.classes.has('vt-at'));
  return { notch, column, keys, did, press, at };
}

test('Down opens the column at the first thing, Up at the last, and both go round', () => {
  const { column, keys, press, at } = setup();
  assert.ok(press('ArrowDown'));
  assert.ok(column.open && keys.isOpen);
  assert.equal(at(), 0);
  press('ArrowUp');
  assert.equal(at(), 2);
  press('ArrowDown');
  assert.equal(at(), 0);
  press('End');
  assert.equal(at(), 2);
  press('Home');
  assert.equal(at(), 0);
  press('Escape');
  press('ArrowUp');
  assert.equal(at(), 2);
});

test('Enter and the menu key are for what the keys are at, and left alone while it is folded', () => {
  const { column, did, press } = setup();
  for (const key of ['Enter', ' ', 'Escape', 'ContextMenu', 'Home']) assert.equal(press(key), false, key);
  press('ArrowDown');
  assert.ok(press('Enter'));
  assert.ok(press('F10', { shiftKey: true }));
  assert.equal(press('F10', { shiftKey: false }), false);
  assert.equal(press('ArrowDown', { altKey: true }), false, 'Alt and an arrow moves a tile');
  assert.deepEqual(did, [['press', column.items[0]], ['menu', column.items[0]]]);
});

test('Escape and leaving fold it, and it is a button again', () => {
  const { notch, column, press, at } = setup();
  for (const leave of [() => press('Escape'), () => notch.dispatchEvent(new Event('blur'))]) {
    press('ArrowDown');
    assert.equal(notch.get('role'), 'toolbar');
    assert.equal(notch.get('aria-activedescendant'), column.items[0].id);
    assert.equal(column.items[0].get('aria-label'), 'pin');
    leave();
    assert.equal(column.open, false);
    assert.equal(at(), -1);
    assert.equal(notch.get('role'), 'button');
    assert.equal(notch.get('aria-activedescendant'), null);
  }
});

test('after a change it is at the same thing, or at what took its place', () => {
  const { column, keys, press, at } = setup();
  press('ArrowDown');
  column.items = [thing({ act: 'new' }), thing({ act: 'tab', tab: '1' })];
  keys.follow();
  assert.equal(at(), 1, 'the tab that was pinned');
  column.items = [thing({ act: 'new' })];
  keys.follow();
  assert.equal(at(), 0, 'the tab is gone');
  column.items = [];
  keys.follow();
  assert.equal(keys.isOpen, false, 'a timer that ended took the place of the column');
});

test('a notch that does not open leaves the arrows alone', () => {
  const { column, keys, press } = setup();
  column.opens = false;
  assert.equal(press('ArrowDown'), false);
  assert.equal(keys.isOpen, false);
});
