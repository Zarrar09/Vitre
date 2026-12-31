import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DefaultBrowser } from '../src/core/default-browser.mjs';

// The system, which may leave it to the user, and a clock that is turned by hand.
function setUp({ asks = true } = {}) {
  const system = { is: false, opened: 0, lastStep: 'Press it there', isDefault: async () => system.is, makeDefault: async () => { system.opened++; system.is ||= !asks; return system.is; } };
  let tick = null;
  const own = new DefaultBrowser({ startup: system, timer: fn => { tick = fn; return () => { tick = null; }; } }), seen = [];
  own.on('change', state => seen.push(state));
  return { system, own, seen, look: () => tick?.(), isWatching: () => tick !== null };
}

test('where the system goes along it is done with one press', async () => {
  const { own, seen, isWatching } = setUp({ asks: false });
  await own.ask();
  assert.deepEqual([seen, isWatching()], [['asking', 'yes'], false]);
});

test('where the user has the last word it waits for it, and sees it by itself', async () => {
  const { system, own, seen, look, isWatching } = setUp();
  await own.ask();
  assert.deepEqual([own.state, own.lastStep, isWatching()], ['waiting', 'Press it there', true]);
  await look();
  assert.equal(own.state, 'waiting');
  await own.refresh();
  assert.equal(own.state, 'waiting', 'coming back to the window does not make it forget');
  system.is = true;
  await look();
  assert.deepEqual([seen, isWatching()], [['asking', 'waiting', 'yes'], false]);
});

test('many presses open the settings once, until it is known how that went', async () => {
  const { system, own } = setUp();
  await Promise.all([own.ask(), own.ask(), own.ask()]);
  assert.equal(system.opened, 1);
  await own.ask();
  assert.deepEqual([system.opened, own.state], [2, 'waiting'], 'and once more where somebody closed them');
});

test('it does not wait for ever, and can be asked again', async () => {
  const { system, own, look, isWatching } = setUp();
  await own.ask();
  for (let i = 0; i < 400; i++) await look();
  assert.deepEqual([isWatching(), own.state], [false, 'no']);
  await own.ask();
  system.is = true;
  await look();
  assert.equal(own.state, 'yes');
});

test('what was changed elsewhere is seen', async () => {
  const { system, own } = setUp();
  system.is = true;
  await own.refresh();
  assert.equal(own.state, 'yes');
  system.is = false;
  await own.refresh();
  assert.equal(own.state, 'no');
});
