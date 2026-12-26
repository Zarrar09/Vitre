import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeedTrail } from '../src/core/speed-trail.mjs';

test('a trail is as high as the file was fast at each step of the way', () => {
  const trail = new SpeedTrail();
  assert.deepEqual(trail.heights(3), [0, 0, 0], 'nothing is known yet');
  for (let i = 1; i <= 50; i++) trail.add(i / 100, i <= 25 ? 100 : 400);
  assert.equal(trail.part, 0.5);
  const heights = trail.heights(5);
  assert.equal(heights[0], 0.25);
  assert.equal(heights[4], 1);
  assert.ok(heights[1] < 0.3 && heights[3] > 0.9, String(heights));
});

test('a trail has no holes where much came at once, and starts over with the file', () => {
  const trail = new SpeedTrail();
  trail.add(0.1, 100);
  trail.add(0.9, 100);
  assert.deepEqual(trail.heights(4), [1, 1, 1, 1]);
  trail.add(0.05, 50);
  assert.equal(trail.part, 0.05);
  assert.deepEqual(trail.heights(3), [1, 1, 1], 'what it was before the start is gone');
});

test('of a file whose size nobody told it has the last speeds, until the size comes in', () => {
  const trail = new SpeedTrail();
  for (let i = 0; i < 500; i++) trail.add(null, i < 450 ? 10 : 100);
  assert.equal(trail.part, null);
  assert.ok(trail.heights(3)[0] < trail.heights(3)[2]);
  trail.add(0.5, 30);
  assert.deepEqual([trail.part, ...trail.heights(2)], [0.5, 1, 1]);
});
