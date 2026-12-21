import { test } from 'node:test';
import assert from 'node:assert/strict';
import { others, sharedPlaces, travel } from '../src/ui/shared-parts.mjs';

// An element with a place on the screen, enough for what is read from it.
function box(y, height, { name, children = [] } = {}) {
  const el = { children, dataset: name ? { shared: name } : {}, style: {}, getBoundingClientRect: () => ({ left: 0, width: 40, top: y - height / 2, height }) };
  const all = [el, ...children.flatMap(c => c.all)];
  el.all = all;
  el.contains = other => all.includes(other);
  el.querySelectorAll = () => all.slice(1).filter(e => e.dataset.shared);
  return el;
}

test('a part of both goes from its old place to its new one, at the size it had (issue #148)', () => {
  const was = box(130, 30, { name: 'clock' }), now = box(260, 32, { name: 'clock' });
  const small = box(100, 104, { children: [was] }), tall = box(100, 376, { children: [now] });
  const ran = [];
  const moving = travel(sharedPlaces(small), tall, { animate: (...args) => ran.push(args) }, 'island');
  assert.deepEqual(moving, [now]);
  assert.equal(was.style.visibility, 'hidden', 'there is one of it, not two');
  const [el, [from, to], options] = ran[0];
  assert.equal(el, now);
  assert.deepEqual(from, { translate: '0px -130px', scale: String(30 / 32) });
  assert.deepEqual(to, { translate: '0px 0px', scale: '1' });
  assert.equal(options.spring, 'island');
});

test('what only one of them has does not move, nor does anything the first time', () => {
  const body = box(0, 100, { children: [box(20, 20, { name: 'playing:2' })] });
  const other = box(0, 100, { children: [box(20, 20, { name: 'playing:1' })] });
  assert.deepEqual(travel(sharedPlaces(other), body, null, 'island'), []);
  assert.deepEqual(travel(sharedPlaces(null), body, null, 'island'), []);
});

test('the rest arrives by itself, also what is beside a part that moves', () => {
  const tile = box(10, 32, { name: 'playing:1' }), meter = box(40, 20), clock = box(90, 30, { name: 'clock', children: [box(80, 15), box(95, 15)] });
  const playing = box(25, 60, { children: [tile, meter] }), lens = box(0, 7);
  const body = box(50, 120, { children: [lens, playing, clock] });
  assert.deepEqual(others(body, [tile, clock]), [lens, meter]);
  assert.deepEqual(others(body, []), [lens, playing, clock]);
});
