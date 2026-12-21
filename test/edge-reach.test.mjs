import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EdgeReach } from '../src/core/edge-reach.mjs';

// A pointer that can be moved, and a clock that can be run on.
function pointer() {
  const opened = [];
  const timers = new Map();
  let id = 0;
  const reach = new EdgeReach(y => opened.push(y), { wait: fn => { timers.set(++id, fn); return id; }, cancel: n => timers.delete(n) });
  return {
    opened, reach,
    go: (...points) => { for (const [distance, y, held] of points) reach.move({ distance, y, held }); },
    rest: () => { for (const [n, fn] of [...timers]) { timers.delete(n); fn(); } },
  };
}

test('pushed at the edge the sidebar opens at once', () => {
  const p = pointer();
  p.go([300, 200], [120, 205], [0, 210]);
  assert.deepEqual(p.opened, [210]);
});

test('a pointer too quick to be seen at the edge counts when it goes past it', () => {
  const p = pointer();
  p.go([700, 200], [260, 210]);
  assert.deepEqual(p.opened, []);
  p.reach.leave({ past: true, y: 220 });
  assert.deepEqual(p.opened, [220]);
});

test('leaving over another edge, or with a button held, does not open it', () => {
  const p = pointer();
  p.go([300, 20]);
  p.reach.leave({ past: false, y: -5 });
  p.go([300, 200]);
  p.reach.leave({ past: true, y: 200, held: true });
  p.reach.leave({ past: true, y: 200 });
  assert.deepEqual(p.opened, [], 'nor does one that was never in the window');
});

test('resting near the edge opens it, passing along it does not', () => {
  const p = pointer();
  p.go([40, 100], [9, 100], [8, 103]);
  assert.deepEqual(p.opened, []);
  p.rest();
  assert.deepEqual(p.opened, [100]);
  p.go([40, 100], [9, 100], [1, 160], [0, 220], [0, 300], [30, 340]);
  p.rest();
  assert.deepEqual(p.opened, [100], 'slid along it and away again');
});

test('selecting text up to the edge does not open it', () => {
  const p = pointer();
  p.go([200, 100, true], [5, 100, true], [0, 100, true]);
  p.rest();
  assert.deepEqual(p.opened, []);
});
