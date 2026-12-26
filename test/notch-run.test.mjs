import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTCH, NotchRun, PET } from '../src/core/notch-run.mjs';

const FRAME = 1 / 60;
// Numbers that are the same every time.
function numbers(seed = 7) { let n = seed; return () => (n = (n * 16807) % 2147483647) / 2147483647; }
const game = (seed, width = 592) => new NotchRun({ width, random: numbers(seed) });
// Jumps for what comes, in time.
function play(run, seconds, { jump = true } = {}) {
  for (let t = 0; t < seconds && run.state === 'running'; t += FRAME) {
    const next = run.things.find(({ kind, x, width }) => kind === 'notch' && x + width > PET.x);
    if (jump && next && !run.isUp && next.x - (PET.x + PET.size) < run.speed * 0.1) run.press();
    run.step(FRAME);
  }
}

test('nothing moves before the first press', () => {
  const run = game();
  run.step(1);
  assert.equal(run.state, 'waiting');
  assert.deepEqual(run.things, []);
  run.press();
  assert.equal(run.state, 'running');
  assert.equal(run.isUp, false, 'the press that begins is not a jump');
});

test('whoever does not jump runs into a notch, and it stops there', () => {
  const run = game();
  let over = 0;
  run.on('over', () => over++);
  run.press();
  play(run, 30, { jump: false });
  assert.equal(run.state, 'over');
  assert.equal(over, 1);
  const { things } = run, at = things.map(t => t.x);
  run.step(1);
  assert.deepEqual(things.map(t => t.x), at);
});

test('it can be played on for minutes, whatever comes', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const run = game(seed);
    run.press();
    play(run, 90);
    assert.equal(run.state, 'running', `with ${seed} it ended at ${run.score}`);
    assert.ok(run.score > 40);
  }
});

test('a notch jumped and food caught are a point each', () => {
  const run = game(3), seen = { passed: 0, caught: 0 };
  run.on('passed', () => seen.passed++);
  run.on('caught', () => seen.caught++);
  run.press();
  play(run, 60);
  assert.ok(seen.passed && seen.caught);
  assert.equal(run.score, seen.passed + seen.caught);
});

test('a short press is a lower jump', () => {
  const top = held => {
    const run = game();
    let most = 0;
    run.press();
    run.press();
    for (let i = 0; i < 60; i++) { run.step(FRAME); if (i === 3 && !held) run.release(); most = Math.max(most, run.y); }
    return most;
  };
  assert.ok(top(true) > NOTCH.high + 30);
  assert.ok(top(false) < top(true) * 0.7);
});

test('a press just before the ground jumps from it, and one in the air does not', () => {
  const run = game(5, 4000);
  let jumps = 0;
  run.on('jump', () => jumps++);
  run.press();
  run.press();
  for (let i = 0; i < 15; i++) run.step(FRAME);
  run.press();
  assert.equal(jumps, 1);
  while (run.isUp) run.step(FRAME);
  run.step(FRAME * 2);
  assert.equal(jumps, 1, 'forgotten by the time it lands');
  run.press();
  while (run.y > 30 || jumps < 2) { run.step(FRAME); if (run.y > 100) break; }
  for (let i = 0; i < 34; i++) run.step(FRAME);
  run.press();
  for (let i = 0; i < 8; i++) run.step(FRAME);
  assert.equal(jumps, 3);
});

test('it begins anew after it ended, and a pause is not made up for', () => {
  const run = game();
  run.press();
  play(run, 30, { jump: false });
  run.press();
  assert.equal(run.state, 'running');
  assert.equal(run.score, 0);
  assert.deepEqual(run.things, []);
  const { speed } = run;
  run.step(60);
  assert.ok(run.speed - speed < 1);
});
