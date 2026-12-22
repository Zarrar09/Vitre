import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAP, PLACE, draggedTo, keepInside, shrinkFor } from '../src/core/notch-place.mjs';

test('a drag puts the notch where the pointer is, and near the middle in the middle (issue #148)', () => {
  assert.deepEqual(draggedTo({ y: 0.31, gap: 6.4 }), { place: 31, gap: 6 });
  assert.equal(draggedTo({ y: 0.515, gap: 10 }).place, PLACE.middle);
  assert.equal(draggedTo({ y: 0.54, gap: 10 }).place, 54);
});

test('it stays on the edge and near it', () => {
  assert.deepEqual(draggedTo({ y: -3, gap: -20 }), { place: PLACE.min, gap: GAP.min });
  assert.deepEqual(draggedTo({ y: 3, gap: 400 }), { place: PLACE.max, gap: GAP.max });
});

const room = { room: 800, top: 40, bottom: 8 };

test('a notch that opens near the end of the edge moves so that all of it is in the window', () => {
  assert.equal(keepInside(0, { at: 400, tall: 376, ...room }), 0, 'in the middle there is room');
  assert.equal(keepInside(0, { at: 100, tall: 376, ...room }), 128, 'its top is 40 from the top');
  assert.equal(keepInside(0, { at: 700, tall: 376, ...room }), -96, 'its foot is 8 from the bottom');
  assert.equal(keepInside(-500, { at: 400, tall: 376, ...room }), -172, 'wherever it would rather go');
});

test('one taller than the window leaves as much out at each end', () => {
  assert.equal(keepInside(0, { at: 100, tall: 1000, room: 800, top: 8, bottom: 8 }), 300);
});

test('a window too low for the open notch gets a smaller one, which fits', () => {
  const low = { room: 420, top: 40, bottom: 8 };
  assert.equal(shrinkFor(300, low), 1);
  const scale = shrinkFor(465, low);
  assert.ok(scale > 0.7 && scale < 1, `scale ${scale}`);
  assert.equal(Math.round(465 * scale), 372);
  assert.equal(shrinkFor(300, { room: 0, top: 40, bottom: 8 }), 1, 'not on screen yet');
});
