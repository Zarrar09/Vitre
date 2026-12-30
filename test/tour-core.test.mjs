import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearStart, placeBubble } from '../src/core/bubble-place.mjs';
import { Follower } from '../src/core/follow.mjs';
import { GESTURES } from '../src/core/tour-gestures.mjs';
import { eventKey, heldModifiers, comboKeys } from '../src/core/hotkeys.mjs';

const room = { w: 1366, h: 768 }, size = { w: 316, h: 120 };
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('a bubble lies beside what it is about, in the window, and points at its middle', () => {
  for (const x of [0, 300, 700, 1340]) for (const y of [0, 200, 420, 740]) {
    const target = { x, y, w: 26, h: 28 }, at = placeBubble({ target, size, room });
    assert.ok(at.x >= 16 && at.y >= 16 && at.x + size.w <= room.w - 16 && at.y + size.h <= room.h - 16, `in the window at ${x} ${y}`);
    assert.ok(!over({ ...at, ...size }, target), `not over it at ${x} ${y}`);
  }
  const { side, y, tail } = placeBubble({ target: { x: 0, y: 380, w: 30, h: 40 }, size, room });
  assert.equal(side, 'right');
  assert.equal(y + tail, 400);
});

test('it takes the side asked for where there is room, and the one with room where not', () => {
  const target = { x: 600, y: 300, w: 60, h: 60 };
  for (const side of ['left', 'right', 'top', 'bottom']) assert.equal(placeBubble({ target, size, room, prefer: side }).side, side);
  assert.equal(placeBubble({ target: { ...target, x: 0 }, size, room, prefer: 'left' }).side, 'right');
  // Nowhere: the one asked for, over the thing itself.
  assert.equal(placeBubble({ target: { x: 200, y: 10, w: 680, h: 580 }, size, room: { w: 880, h: 600 }, prefer: 'left' }).side, 'left');
});

test('without anything to be about it is in the middle', () => {
  assert.deepEqual(placeBubble({ target: null, size, room }), { x: 525, y: 324, side: null, tail: 0 });
});

test('it keeps off what else is open, wherever there is room', () => {
  const lies = (at, box) => over({ ...at, ...size }, box);
  // The notes in the middle, with nothing to point at: beside them.
  const notes = { x: 420, y: 120, w: 620, h: 560 };
  assert.ok(!lies(placeBubble({ target: null, size, room, keep: [notes] }), notes));
  // The edge that the tabs come from, with the notch right above it.
  const notch = { x: 4, y: 300, w: 44, h: 170 }, edge = { x: 0, y: 490, w: 18, h: 260 };
  const at = placeBubble({ target: edge, size, room, keep: [notch] });
  assert.ok(!lies(at, notch) && !lies(at, edge) && at.side === 'right');
  // A picture that has to stay in sight, in a small window.
  const picture = { x: 300, y: 250, w: 560, h: 190 }, small = { w: 910, h: 512 };
  assert.equal(placeBubble({ target: picture, size: { w: 316, h: 170 }, room: small, prefer: 'left' }).side, 'top');
});

test('a drawn pointer comes to its thing without passing over the words', () => {
  const to = { x: 22, y: 380 }, bubble = { x: 64, y: 300, w: 316, h: 180 }, free = { x: 60, y: 700 };
  assert.equal(clearStart(to, { from: free, bubble, room }), free);
  assert.equal(clearStart(to, { from: free, bubble: null, room }), free);
  const from = clearStart(to, { from: { x: 300, y: 440 }, bubble, room });
  for (let i = 0; i <= 20; i++) {
    const x = from.x + (to.x - from.x) * i / 20, y = from.y + (to.y - from.y) * i / 20;
    assert.ok(!over({ x, y, w: 1, h: 1 }, bubble) && x > 0 && y > 0 && x < room.w && y < room.h);
  }
});

test('a follower starts where it is wanted, glides after it, and comes to rest there', () => {
  const follower = new Follower();
  assert.deepEqual(follower.step({ x: 10 }, 16), { x: 10 });
  const first = follower.step({ x: 110 }, 16).x;
  assert.ok(first > 10 && first < 30, `not there at once: ${first}`);
  // A busy window makes it late, and not wild.
  assert.ok(follower.step({ x: 110 }, 5000).x < 130);
  for (let i = 0; i < 120; i++) follower.step({ x: 110 }, 16);
  assert.equal(follower.at.x, 110);
});

test('every gesture starts and ends unseen, stays near the window, and gets to its target', () => {
  const target = { x: 500, y: 300, w: 120, h: 80 }, from = { x: 900, y: 600 };
  for (const [name, { ms, at }] of Object.entries(GESTURES)) {
    const path = Array.from({ length: 101 }, (_, i) => at(i / 100, { target, from }));
    assert.ok(ms > 1000, name);
    assert.equal(path[0].seen, 0, name);
    assert.ok(path[100].seen < 1e-9, name);
    assert.ok(path.every(({ x, y }) => Number.isFinite(x + y) && x > 400 && x < 950 && y > 200 && y < 650), name);
    assert.ok(path.some(({ x, y }) => x >= target.x && x <= target.x + target.w && y >= target.y && y <= target.y + target.h), name);
    // Never faster than a hand, in pixels per millisecond.
    for (let i = 1; i < path.length; i++) assert.ok(Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y) / (ms / 100) < 2.5, `${name} at ${i}`);
  }
});

test('only the moves that press go down, and they let go again', () => {
  const box = { target: { x: 0, y: 300, w: 18, h: 80 }, from: { x: 400, y: 500 } };
  const presses = Object.entries(GESTURES).filter(([, { at }]) => Array.from({ length: 101 }, (_, i) => at(i / 100, box)).some(p => p.down)).map(([name]) => name);
  assert.deepEqual(presses.sort(), ['drag', 'draw', 'press']);
  for (const name of presses) assert.equal(GESTURES[name].at(1, box).down, false);
});

test('a key that is pressed is found among those that are drawn', () => {
  const press = (code, key, held = {}) => ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held });
  const drawn = comboKeys('Alt+ArrowLeft', 'windows'), e = press('ArrowLeft', 'ArrowLeft', { altKey: true });
  assert.deepEqual([...heldModifiers(e, 'windows'), eventKey(e, 'windows')], drawn);
  assert.deepEqual([...heldModifiers(press('KeyL', 'l', { ctrlKey: true }), 'windows'), eventKey(press('KeyL', 'l'), 'windows')], comboKeys('Mod+L', 'windows'));
  assert.equal(eventKey(press('AltLeft', 'Alt', { altKey: true }), 'windows'), null);
});
