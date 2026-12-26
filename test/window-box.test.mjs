import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitBox, meet, oddly, pullBox } from '../src/core/window-box.mjs';

const box = (x, y, w, h) => ({ x, y, w, h });

test('the part two boxes share', () => {
  assert.deepEqual(meet(box(0, 0, 10, 10), box(6, 4, 10, 10)), box(6, 4, 4, 6));
  assert.equal(meet(box(0, 0, 10, 10), box(10, 0, 5, 5)), null, 'side by side they share nothing');
});

test('boxes that lie over each other are an odd number deep wherever there is one', () => {
  const boxes = [box(0, 0, 10, 10), box(5, 5, 10, 10), box(8, 2, 4, 20), box(30, 30, 2, 2)];
  const inside = (x, y) => b => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
  const parts = oddly(boxes);
  for (let x = 0.5; x < 34; x++) {
    for (let y = 0.5; y < 34; y++) assert.equal(parts.filter(inside(x, y)).length % 2 === 1, boxes.some(inside(x, y)), `at ${x}, ${y}`);
  }
});

test('a box stays below what is taken at the top', () => {
  const room = { w: 1000, h: 800, top: 34 }, min = { w: 300, h: 320 };
  assert.deepEqual(fitBox(box(500, 0, 400, 500), room, min), box(500, 42, 400, 500));
  assert.deepEqual(fitBox(box(500, 8, 400, 784), room, min), box(500, 42, 400, 750), 'and is no taller than the rest');
  assert.deepEqual(pullBox(box(500, 100, 400, 500), 'n', 0, -90, room, min), box(500, 42, 400, 558));
  assert.equal(pullBox(box(500, 100, 400, 500), 'n', 0, -99, { w: 1000, h: 800 }, min).y, 8);
});

test('a box is kept inside a window that is too small for it', () => {
  assert.deepEqual(fitBox(box(900, 100, 392, 560), { w: 500, h: 400 }, { w: 300, h: 320 }), box(100, 8, 392, 384));
});

test('a box keeps out of the corner where the buttons of the window are', () => {
  const room = { w: 1000, h: 800, corner: { w: 150, h: 36 } }, min = { w: 300, h: 320 };
  assert.deepEqual(fitBox(box(500, 0, 400, 500), room, min), box(500, 44, 400, 500), 'under them');
  assert.deepEqual(fitBox(box(442, 0, 400, 500), room, min), box(442, 8, 400, 500), 'or beside them');
  assert.deepEqual(pullBox(box(400, 8, 400, 500), 'e', 300, 0, room, min), box(400, 8, 442, 500));
  assert.deepEqual(pullBox(box(400, 60, 400, 500), 'e', 300, 0, room, min), box(400, 60, 592, 500));
  assert.deepEqual(pullBox(box(400, 100, 400, 500), 'ne', 300, -99, room, min), box(400, 44, 592, 556));
  const wide = { w: 1000, h: 800, top: 60, corner: { w: 150, h: 36 } };
  assert.equal(fitBox(box(500, 0, 400, 500), wide, min).y, 68, 'a top bar that is higher than they are counts instead');
});
