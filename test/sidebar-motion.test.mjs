import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagePlacement } from '../src/ui/notch.mjs';
import { SPRINGS, solveSpring } from '../src/core/motion.mjs';

test('a peek slides the page aside and never resizes it', () => {
  const p = pagePlacement('peek', { shift: 268 });
  assert.equal(p.translate, '268px 0px');
  assert.equal(p.marginStart, '');
  assert.equal(p.marginEnd, '');
  assert.equal(p.card, false);
  assert.equal(p.peek, true);
  assert.equal(pagePlacement('peek', { shift: 268, right: true }).translate, '-268px 0px', 'away from a sidebar on the right');
});

test('docking resizes the page once, beside the sidebar, and hiding puts it back', () => {
  assert.deepEqual(pagePlacement('docked', { shift: 268 }), { card: true, peek: false, marginStart: '268px', marginEnd: '', translate: '' });
  assert.deepEqual(pagePlacement('docked', { shift: 268, right: true }), { card: true, peek: false, marginStart: '', marginEnd: '268px', translate: '' });
  assert.deepEqual(pagePlacement('hidden', { shift: 268 }), { card: false, peek: false, marginStart: '', marginEnd: '', translate: '' });
});

test('the sidebar glides: no overshoot, softer than snappy, settled in under half a second', () => {
  const glide = solveSpring(SPRINGS.glide);
  const snappy = solveSpring(SPRINGS.snappy);
  assert.ok(Math.max(...glide.samples) <= 1.001, 'it never overshoots');
  assert.ok(glide.samples[3] < snappy.samples[3], 'it starts softer than snappy');
  assert.ok(glide.duration > snappy.duration && glide.duration < 500, `settles in ${Math.round(glide.duration)}ms`);
});
