import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oncePerFrame } from '../src/core/frame.mjs';

function fakeWindow() {
  const asked = new Map();
  let last = 0;
  return {
    requestAnimationFrame: run => { asked.set(++last, run); return last; },
    cancelAnimationFrame: id => asked.delete(id),
    draw() { const now = [...asked.values()]; asked.clear(); for (const run of now) run(); },
  };
}

test('work asked for many times is done once a frame', () => {
  const win = fakeWindow();
  let done = 0;
  const ask = oncePerFrame(win, () => done++);
  ask(); ask(); ask();
  assert.equal(done, 0, 'not on the spot');
  win.draw();
  assert.equal(done, 1);
  win.draw();
  assert.equal(done, 1, 'nor again unasked');
  ask();
  win.draw();
  assert.equal(done, 2);
});

test('it can be asked for again from within, and taken back', () => {
  const win = fakeWindow();
  let done = 0;
  const ask = oncePerFrame(win, () => { if (++done < 3) ask(); });
  ask();
  for (let i = 0; i < 5; i++) win.draw();
  assert.equal(done, 3);
  ask();
  ask.cancel();
  win.draw();
  assert.equal(done, 3);
  ask();
  win.draw();
  assert.equal(done, 4, 'it works on after that');
});
