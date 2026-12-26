import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN_MS, AlertStack, MOST, STAYS_MS } from '../src/core/alerts.mjs';

function setup() {
  let now = 0;
  const timers = new Set(), gone = [];
  const stack = new AlertStack({ after(ms, fn) { const timer = { at: now + ms, fn }; timers.add(timer); return () => timers.delete(timer); } });
  stack.on('gone', ({ id }) => gone.push(id));
  const pass = ms => { now += ms; for (const timer of [...timers]) if (timer.at <= now && timers.delete(timer)) timer.fn(); };
  return { stack, gone, pass, ids: () => stack.list.map(a => a.id), timers };
}

test('a message goes by itself after a while, and one that waits for an answer does not', () => {
  const { stack, gone, pass, ids } = setup();
  stack.add({ id: 1, name: 'a' });
  stack.add({ id: 2, name: 'b', stays: true });
  assert.deepEqual(ids(), [2, 1], 'the newest first');
  pass(STAYS_MS - 1);
  assert.deepEqual(gone, []);
  pass(1);
  assert.deepEqual(gone, [1]);
  pass(STAYS_MS * 10);
  assert.deepEqual(ids(), [2]);
});

test('none goes while somebody points at them, nor right after', () => {
  const { stack, gone, pass, ids } = setup();
  stack.add({ id: 1 });
  pass(STAYS_MS - 100);
  stack.hold(true);
  stack.add({ id: 2 });
  pass(STAYS_MS * 5);
  assert.deepEqual(ids(), [2, 1]);
  stack.hold(false);
  pass(AGAIN_MS - 1);
  assert.deepEqual(gone, []);
  pass(1);
  assert.deepEqual(gone, [1, 2]);
});

test('one of the same name takes the place of the one before', () => {
  const { stack, gone, pass, ids } = setup();
  stack.add({ id: 1, name: 'a' });
  stack.add({ id: 2, name: 'b' });
  pass(STAYS_MS - 1);
  stack.add({ id: 3, name: 'a' });
  assert.deepEqual(ids(), [2, 3]);
  assert.deepEqual(gone, [1]);
  pass(1);
  assert.deepEqual(ids(), [3], 'its time starts anew');
});

test('those without a name never take the place of each other', () => {
  const { stack, ids } = setup();
  stack.add({ id: 1, name: '' });
  stack.add({ id: 2, name: '' });
  assert.deepEqual(ids(), [2, 1]);
});

test('with too many the oldest makes way, but not one that waits for an answer', () => {
  const { stack, gone, ids } = setup();
  stack.add({ id: 1, stays: true });
  for (let id = 2; id <= MOST + 1; id++) stack.add({ id });
  assert.deepEqual(gone, [2]);
  assert.equal(ids().length, MOST);
  assert.equal(ids().at(-1), 1);
});

test('with only such ones the oldest makes way all the same, never the new one', () => {
  const { stack, gone, ids } = setup();
  for (let id = 1; id <= MOST + 1; id++) stack.add({ id, stays: true });
  assert.deepEqual(gone, [1]);
  assert.equal(ids()[0], MOST + 1);
});

test('after the last was closed under the pointer, the next one goes by itself again', () => {
  const { stack, gone, pass, timers } = setup();
  stack.add({ id: 1 });
  stack.hold(true);
  stack.remove(1);
  assert.equal(timers.size, 0);
  stack.add({ id: 2 });
  pass(STAYS_MS);
  assert.deepEqual(gone, [1, 2]);
});
