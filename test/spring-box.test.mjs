import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Motion, SPRINGS, sampleSpring, solveSpring } from '../src/core/motion.mjs';
import { SpringBox } from '../src/ui/spring-box.mjs';

// An element whose animations stand at a time the test chooses.
function fakeElement() {
  const el = { style: {}, plays: [] };
  el.animate = (frames, timing) => {
    const anim = { frames, timing, currentTime: 0, cancelled: false, finished: new Promise(() => {}), cancel() { this.cancelled = true; },
      effect: { getComputedTiming: () => ({ progress: anim.progress ?? 0 }) } };
    el.plays.push(anim);
    return anim;
  };
  return el;
}
const motion = () => new Motion({ matchMedia: null, supportsLinear: true });

test('a spring sampled partway agrees with the one that is played', () => {
  const { samples } = solveSpring(SPRINGS.island);
  const { x, v } = sampleSpring(SPRINGS.island, 100);
  assert.ok(Math.abs(x - samples[6]) < 0.01, 'six frames in');
  assert.ok(v > 0);
  assert.ok(Math.max(...samples) > 1.005 && Math.max(...samples) < 1.05, 'a small overshoot');
  assert.ok(Math.max(...solveSpring(SPRINGS.islandFold).samples) < 1.004, 'folding does not overshoot');
});

test('the first size is set at once, the next one springs from it', () => {
  const el = fakeElement();
  const box = new SpringBox(el, motion());
  box.to({ width: 16, height: 80 });
  assert.equal(el.plays.length, 0);
  assert.deepEqual(el.style, { width: '16px', height: '80px' });
  box.to({ width: 50, height: 80 });
  assert.equal(el.plays.length, 1, 'only what changes moves');
  assert.deepEqual(el.plays[0].frames, [{ width: '16px' }, { width: '50px' }]);
  assert.equal(el.style.width, '50px');
});

test('a change of mind takes over from where the box is and how fast it goes', () => {
  const el = fakeElement();
  const box = new SpringBox(el, motion());
  box.to({ height: 100 });
  box.to({ height: 300 });
  const grow = el.plays[0];
  grow.currentTime = 100;
  grow.progress = sampleSpring(SPRINGS.island, 100).x;
  const { value, speed } = box.now('height');
  assert.ok(value > 100 && value < 300 && speed > 0);
  box.to({ height: 100 }, { spring: 'islandFold' });
  const fold = el.plays[1];
  assert.equal(grow.cancelled, true);
  assert.deepEqual(fold.frames[0], { height: `${value}px` });
  // Still growing as it turns round, so it first moves away from where it is going.
  const eased = fold.timing.easing.match(/-?[\d.]+/g).map(Number);
  assert.ok(Math.min(...eased) < 0, 'it keeps growing for a moment');
});

test('with reduced motion the box just changes too, and only what is in it may fade', () => {
  const el = fakeElement();
  const reduced = motion();
  reduced.mode = 'reduced';
  const box = new SpringBox(el, reduced);
  box.to({ width: 32, height: 104 });
  box.to({ width: 50, height: 376, y: 20 });
  assert.equal(el.style.height, '376px');
  assert.equal(el.plays.length, 0);
});

test('with motion off the box just changes', () => {
  const el = fakeElement();
  const box = new SpringBox(el, new Motion({ mode: 'off', matchMedia: null }));
  box.to({ width: 16 });
  box.to({ width: 50 });
  assert.equal(el.plays.length, 0);
  assert.equal(el.style.width, '50px');
});
