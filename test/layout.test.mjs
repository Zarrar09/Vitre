import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialRadii, spreadOnRings, dialLayout, dialAim, itemTowards, listLayout, gridLayout } from '../src/core/layout.mjs';

const vp = { width: 1280, height: 800 };
const middle = { x: 640, y: 400 };
const TAU = Math.PI * 2;
const DIAL = { radius: 104, spacing: 60, gap: 62, single: 14, edge: 36, viewport: vp };
const dial = (count, more) => dialLayout({ count, anchor: middle, ...DIAL, ...more });
const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is ${b}`);

test('the first tab of the dial is straight above the pointer', () => {
  const { items, center } = dial(1);
  assert.deepEqual(center, middle);
  near(items[0].x, 0);
  near(items[0].y, -104);
});

test('a few tabs are evenly spaced on one ring, which grows with them', () => {
  const eight = dial(8);
  assert.deepEqual(eight.radii, [104]);
  const gaps = eight.items.map((it, i) => Math.hypot(it.x - eight.items[(i + 1) % 8].x, it.y - eight.items[(i + 1) % 8].y));
  for (const g of gaps) near(g, gaps[0]);
  const fourteen = dial(14);
  assert.equal(fourteen.radii.length, 1);
  near(fourteen.radii[0], (14 * 60) / TAU);
});

test('more tabs are spread over rings, about as far apart on each', () => {
  for (const count of [15, 20, 24, 40]) {
    const radii = dialRadii(count, DIAL);
    const spread = spreadOnRings(count, radii, DIAL.spacing);
    assert.equal(spread.reduce((a, b) => a + b), count);
    assert.ok(radii.length > 1);
    const room = spread.map((n, i) => (TAU * radii[i]) / n);
    assert.ok(Math.max(...room) / Math.min(...room) < 1.35, `${count} tabs: ${room.map(Math.round)}`);
    assert.ok(Math.min(...room) >= 52, `${count} tabs do not touch: ${room.map(Math.round)}`);
  }
});

test('the dial stays inside the window, and in the middle of one too small for it', () => {
  for (const anchor of [{ x: 0, y: 400 }, { x: 1280, y: 400 }, { x: 640, y: 0 }, { x: 640, y: 800 }, { x: 0, y: 0 }, { x: 1280, y: 800 }]) {
    const { center, size } = dial(24, { anchor });
    assert.ok(center.x - size >= 12 && center.x + size <= vp.width - 12, `across for ${JSON.stringify(anchor)}`);
    assert.ok(center.y - size >= 12 && center.y + size <= vp.height - 12, `down for ${JSON.stringify(anchor)}`);
  }
  assert.deepEqual(dial(24, { viewport: { width: 300, height: 200 } }).center, { x: 150, y: 100 });
});

test('an open dial keeps its place and size while tabs come and go', () => {
  const open = dial(24);
  const typed = dial(3, { at: open });
  assert.deepEqual([typed.center, typed.radii, typed.size], [open.center, open.radii, open.size]);
  assert.ok(typed.items.every(it => it.ring === 0), 'a few of them gather on the inner ring');
  assert.deepEqual(dial(0).items, []);
});

test('a point on the dial is aimed at the tab in its direction, on the ring closest to it', () => {
  const four = dial(4);   // up, right, down, left
  assert.deepEqual([[0, -50], [50, 4], [-4, 50], [-50, 0]].map(([x, y]) => dialAim(four, x, y)), [0, 1, 2, 3]);
  const many = dial(24);
  many.items.forEach((it, i) => assert.equal(dialAim(many, it.x * 1.03, it.y * 1.03), i));
  assert.equal(dialAim({ items: [], radii: [104] }, 10, 10), -1);
});

test('an arrow key goes to the closest tab in its direction', () => {
  const { items } = dial(4);
  assert.equal(itemTowards(items, 0, { x: 1, y: 0 }), 1);
  assert.equal(itemTowards(items, 1, { x: 0, y: 1 }), 2);
  assert.equal(itemTowards(items, 0, { x: 0, y: -1 }), null);
});

const LIST = { row: 50, width: 368, header: 50, viewport: vp };

test('the list opens down and to the right of the pointer, and turns round near the edges', () => {
  const a = listLayout({ count: 5, anchor: { x: 100, y: 100 }, ...LIST });
  assert.deepEqual([a.x, a.y, a.height], [110, 110, 50 + 16 + 5 * 50]);
  const b = listLayout({ count: 5, anchor: { x: 1270, y: 790 }, ...LIST });
  assert.deepEqual([b.x, b.y], [1270 - 10 - 368, 790 - 10 - b.height]);
});

test('the list shows as many rows as fit and says when there are more', () => {
  const l = listLayout({ count: 100, anchor: { x: 10, y: 10 }, ...LIST });
  assert.ok(l.rows < 100 && l.scrolls);
  assert.ok(l.y + l.height <= vp.height - 12);
  assert.equal(listLayout({ count: 40, anchor: { x: 0, y: 0 }, most: 8, ...LIST }).rows, 8);
});

test('an open list keeps its corner and only changes height', () => {
  const open = listLayout({ count: 12, anchor: middle, ...LIST });
  const typed = listLayout({ count: 3, anchor: middle, at: open, ...LIST });
  assert.deepEqual([typed.x, typed.y, typed.height], [open.x, open.y, 50 + 16 + 3 * 50]);
  // Opened low in the window, more tabs scroll instead of running past its bottom.
  const low = listLayout({ count: 40, anchor: { x: 0, y: 0 }, at: { x: 20, y: 600 }, ...LIST });
  assert.ok(low.scrolls && low.y + low.height <= vp.height - 12);
});

const CARDS = { card: { width: 208, height: 160 }, gap: 12, padding: 14, across: 4, header: 50, viewport: vp };

test('cards are in rows as even as they can be, around the pointer', () => {
  const at = count => gridLayout({ count, anchor: middle, ...CARDS });
  assert.deepEqual([1, 2, 3, 5, 6, 8, 9].map(n => [at(n).cols, at(n).rows]), [[1, 1], [2, 1], [3, 1], [3, 2], [3, 2], [4, 2], [3, 3]]);
  const g = at(2);
  assert.equal(g.width, 28 + 2 * 208 + 12);
  assert.equal(g.x, 640 - g.width / 2);
});

test('cards stay inside the window, scroll when there are more, and keep their corner', () => {
  const open = gridLayout({ count: 30, anchor: { x: 1270, y: 790 }, ...CARDS });
  assert.ok(open.scrolls && open.rows === 3);
  assert.ok(open.x + open.width <= vp.width - 16 && open.y + open.height <= vp.height - 16);
  const typed = gridLayout({ count: 2, anchor: middle, at: open, ...CARDS });
  assert.deepEqual([typed.x, typed.y, typed.cols, typed.width, typed.rows], [open.x, open.y, open.cols, open.width, 1]);
  const narrow = gridLayout({ count: 4, anchor: { x: 0, y: 0 }, ...CARDS, viewport: { width: 300, height: 260 } });
  assert.deepEqual([narrow.cols, narrow.rows], [1, 1]);
});
