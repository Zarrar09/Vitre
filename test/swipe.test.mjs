import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Swipe } from '../src/core/swipe.mjs';

// Feeds a swipe one wheel event every 16 ms and returns the steps it made, with their times.
function run(swipe, deltas, from = 0) {
  const steps = [];
  deltas.forEach((d, i) => {
    const [deltaX, deltaY] = Array.isArray(d) ? d : [d, 0];
    const time = from + i * 16;
    const { step } = swipe.move({ deltaX, deltaY }, time);
    if (step) steps.push([step, time]);
  });
  return steps;
}
const push = [4, 10, 18, 24, 26, 24, 20];
const fading = Array.from({ length: 50 }, (_, i) => 18 * 0.93 ** i);

test('one swipe makes one step, however long it fades out', () => {
  const steps = run(new Swipe(), [...push, ...fading]);
  assert.equal(steps.length, 1);
  assert.equal(steps[0][0], 1);
  assert.equal(run(new Swipe(), [...push, ...fading].map(x => -x))[0][0], -1);
});

test('a second swipe counts, after a pause or while the first still fades', () => {
  const s = new Swipe();
  assert.equal(run(s, push).length, 1);
  assert.equal(run(s, push, 1000).length, 1);
  assert.equal(run(new Swipe(), [...push, ...fading.slice(0, 25), ...push]).length, 2);
});

test('scrolling the list is no swipe, nor is a scroll that drifts', () => {
  const s = new Swipe();
  assert.equal(run(s, Array(40).fill([0, 30])).length, 0);
  assert.equal(s.sideways, false);
  assert.equal(run(new Swipe(), Array(60).fill([6, 20])).length, 0);
});

test('a small nudge follows the fingers and makes no step', () => {
  const s = new Swipe();
  assert.deepEqual(s.move({ deltaX: 4, deltaY: 0 }, 0), { offset: 0, step: 0 }, 'not clear yet');
  assert.deepEqual(s.move({ deltaX: 10, deltaY: 1 }, 16), { offset: 14, step: 0 });
  assert.equal(s.sideways, true);
  assert.deepEqual(s.move({ deltaX: 10, deltaY: 0 }, 900), { offset: 10, step: 0 }, 'after a pause it starts again');
});

test('a wheel that counts in lines steps too', () => {
  const s = new Swipe();
  assert.equal(s.move({ deltaX: 3, deltaY: 0, deltaMode: 1 }, 0).step, 1);
});
