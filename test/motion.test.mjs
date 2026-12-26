import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveSpring, springEasing, Motion, SPRINGS } from '../src/core/motion.mjs';

test('springs settle at 1 within the time limit', () => {
  for (const [name, spring] of Object.entries(SPRINGS)) {
    const { samples, duration } = solveSpring(spring);
    assert.equal(samples.at(-1), 1, name);
    assert.ok(duration > 100 && duration < 2000, `${name} took ${duration}ms`);
  }
});

test('bouncy overshoots, snappy barely does', () => {
  const peak = s => Math.max(...solveSpring(s).samples);
  assert.ok(peak(SPRINGS.bouncy) > 1.1);
  assert.ok(peak(SPRINGS.snappy) < 1.05);
});

test('springEasing builds a cached CSS linear() string', () => {
  const a = springEasing(SPRINGS.gentle);
  assert.match(a.easing, /^linear\(0, .*1\)$/);
  assert.equal(springEasing(SPRINGS.gentle), a);
});

test('modes: off returns no timing, reduced is short and drops movement', () => {
  const m = new Motion({ matchMedia: null, supportsLinear: true });
  assert.ok(m.timing('snappy').easing.startsWith('linear('));
  m.mode = 'off';
  assert.equal(m.timing(), null);
  m.mode = 'reduced';
  assert.deepEqual(m.timing(), { duration: 120, easing: 'ease-out' });
  assert.deepEqual(m.keyframes([{ transform: 'scale(0)', opacity: 0 }, { transform: 'none', opacity: 1 }]), [{ opacity: 0 }, { opacity: 1 }]);
  assert.equal(m.keyframes([{ transform: 'scale(0)' }, { transform: 'none' }]), null);
});

test('system reduced motion preference wins over full', () => {
  const mq = { matches: true, addEventListener() {} };
  const m = new Motion({ matchMedia: () => mq, supportsLinear: true });
  assert.equal(m.effective, 'reduced');
});

test('speed scales duration', () => {
  const m = new Motion({ matchMedia: null, supportsLinear: false });
  const base = m.timing('gentle').duration;
  m.speed = 2;
  assert.equal(m.timing('gentle').duration, Math.round(springEasing(SPRINGS.gentle).duration / 2));
  assert.ok(m.timing('gentle').duration < base);
  assert.match(m.timing('gentle').easing, /cubic-bezier/);
});

test('animate resolves when motion is off or element cannot animate', async () => {
  const m = new Motion({ matchMedia: null, mode: 'off' });
  await m.animate({}, [{ opacity: 0 }, { opacity: 1 }]);
  m.mode = 'full';
  await m.animate({}, [{ opacity: 0 }, { opacity: 1 }]);
});

test('onChange reports the effective mode from the setting and from the OS', () => {
  let handler = null;
  const mq = { matches: false, addEventListener: (_t, fn) => { handler = fn; }, removeEventListener: () => { handler = null; } };
  const m = new Motion({ matchMedia: () => mq, supportsLinear: true });
  const seen = [];
  m.onChange(e => seen.push(e));
  m.mode = 'full';
  handler({ matches: true });
  m.mode = 'off';
  m.mode = 'reduced';
  handler({ matches: false });
  assert.deepEqual(seen, ['reduced', 'off', 'reduced']);
  m.dispose();
  assert.equal(handler, null);
});

test('motion behind a switch of its own goes by both (issue #303)', async () => {
  const m = new Motion({ matchMedia: null, supportsLinear: true }), played = [];
  const el = { animate: frames => { played.push(frames); return { finished: Promise.resolve() }; } };
  let on = true;
  const own = m.behind(() => on), frames = [{ opacity: 0 }, { opacity: 1 }];
  await own.animate(el, frames);
  assert.equal(own.effective, 'full');
  on = false;
  await own.animate(el, frames);
  assert.equal(own.play(el, frames), null);
  assert.equal(own.effective, 'off');
  assert.equal(played.length, 1);
  on = true;
  m.mode = 'reduced';
  assert.equal(own.effective, 'reduced');
});
