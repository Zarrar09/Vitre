import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radialLayout, listLayout, stackLayout, ringCapacities, nearestByAngle } from '../src/core/layout.mjs';

const vp = { width: 1280, height: 800 };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('single item sits straight above the cursor', () => {
  const { items, center } = radialLayout({ count: 1, center: { x: 640, y: 400 }, radius: 150, viewport: vp });
  assert.equal(items.length, 1);
  assert.ok(Math.abs(items[0].x - 640) < 1e-9);
  assert.equal(items[0].y, center.y - 150);
});

test('eight items are evenly spaced on one ring', () => {
  const { items, center } = radialLayout({ count: 8, center: { x: 640, y: 400 }, radius: 150, perRing: 10, viewport: vp });
  assert.ok(items.every(i => i.ring === 0));
  for (const it of items) assert.ok(Math.abs(dist(it, center) - 150) < 1e-6);
  const gaps = items.map((it, i) => dist(it, items[(i + 1) % 8]));
  for (const g of gaps) assert.ok(Math.abs(g - gaps[0]) < 1e-6);
});

test('forty items overflow to outer rings with growing capacity', () => {
  const caps = ringCapacities(40, { radius: 150, perRing: 10, ringGap: 76 });
  assert.equal(caps.reduce((a, b) => a + b), 40);
  assert.ok(caps[1] > caps[0]);
  const { items } = radialLayout({ count: 40, center: { x: 640, y: 400 }, radius: 150, perRing: 10, viewport: { width: 4000, height: 4000 } });
  assert.equal(items.length, 40);
  assert.equal(Math.max(...items.map(i => i.ring)), caps.length - 1);
});

test('centre is pushed inside the viewport at every edge', () => {
  const itemSize = 64, margin = 12;
  for (const center of [{ x: 0, y: 400 }, { x: 1280, y: 400 }, { x: 640, y: 0 }, { x: 640, y: 800 }, { x: 0, y: 0 }, { x: 1280, y: 800 }]) {
    const { items } = radialLayout({ count: 12, center, radius: 150, perRing: 10, itemSize, margin, viewport: vp });
    for (const it of items) {
      assert.ok(it.x - itemSize / 2 >= margin - 1e-6 && it.x + itemSize / 2 <= vp.width - margin + 1e-6, `x in view for ${JSON.stringify(center)}`);
      assert.ok(it.y - itemSize / 2 >= margin - 1e-6 && it.y + itemSize / 2 <= vp.height - margin + 1e-6, `y in view for ${JSON.stringify(center)}`);
    }
  }
});

test('too small viewport centres the ring', () => {
  const { center } = radialLayout({ count: 40, center: { x: 10, y: 10 }, radius: 150, viewport: { width: 300, height: 200 } });
  assert.deepEqual(center, { x: 150, y: 100 });
});

test('zero items', () => {
  assert.deepEqual(radialLayout({ count: 0, center: { x: 1, y: 2 } }).items, []);
});

test('list opens down right and flips near edges', () => {
  const a = listLayout({ count: 5, anchor: { x: 100, y: 100 }, viewport: vp });
  assert.equal(a.flipX, false);
  assert.equal(a.flipY, false);
  assert.equal(a.x, 110);
  const b = listLayout({ count: 5, anchor: { x: 1270, y: 790 }, viewport: vp });
  assert.equal(b.flipX, true);
  assert.equal(b.flipY, true);
  assert.ok(b.x + b.width <= vp.width - 12 && b.y + b.height <= vp.height - 12);
});

test('list caps rows to the viewport and reports scrolling', () => {
  const l = listLayout({ count: 100, anchor: { x: 10, y: 10 }, itemHeight: 40, viewport: vp });
  assert.ok(l.rows < 100);
  assert.equal(l.scrolls, true);
  assert.ok(l.y + l.height <= vp.height - 12 + 1e-9);
});

test('a list that is already open stays where it is and only changes height', () => {
  const opts = { itemHeight: 40, header: 46, viewport: vp };
  const open = listLayout({ count: 12, anchor: { x: 640, y: 380 }, ...opts });
  const at = { x: open.x, y: open.y };
  const typed = listLayout({ count: 3, anchor: { x: 640, y: 380 }, at, ...opts });
  assert.deepEqual([typed.x, typed.y], [open.x, open.y]);
  assert.equal(typed.height, 46 + 16 + 3 * 40);
  // Opened low in the window, more tabs scroll instead of running past its bottom.
  const low = listLayout({ count: 40, anchor: { x: 0, y: 0 }, at: { x: 20, y: 600 }, ...opts });
  assert.equal(low.scrolls, true);
  assert.ok(low.y + low.height <= vp.height - 12);
  assert.equal(listLayout({ count: 40, anchor: { x: 0, y: 0 }, most: 10, ...opts }).rows, 10);
});

test('nearestByAngle picks the item in the pointed direction', () => {
  const center = { x: 0, y: 0 };
  const { items } = radialLayout({ count: 4, center, radius: 100 });
  // Items: up, right, down, left.
  assert.equal(nearestByAngle(items, center, 0), 1);
  assert.equal(nearestByAngle(items, center, Math.PI / 2), 2);
  assert.equal(nearestByAngle(items, center, Math.PI), 3);
  assert.equal(nearestByAngle(items, center, -Math.PI / 2), 0);
});

test('stack layout centres the cards on the pointer and keeps them on screen', () => {
  const viewport = { width: 1200, height: 800 };
  const a = stackLayout({ count: 3, anchor: { x: 600, y: 400 }, viewport });
  assert.equal(a.cols, 3);
  assert.equal(a.width, 220 + 2 * 136);
  assert.equal(a.x, 600 - a.width / 2);
  assert.equal(a.y, 400 - 172 / 2);
  assert.deepEqual(a.items.map(p => p.x), [a.x, a.x + 136, a.x + 272]);
  assert.equal(a.scrolls, false);
  const edge = stackLayout({ count: 3, anchor: { x: 20, y: 790 }, viewport });
  assert.equal(edge.x, 16);
  assert.equal(edge.y, 800 - 16 - 172);
});

test('stack layout shows as many cards as fit and says when there are more', () => {
  const L = stackLayout({ count: 30, anchor: { x: 500, y: 300 }, viewport: { width: 1000, height: 600 } });
  assert.equal(L.cols, Math.floor((1000 - 32 - 220) / 136) + 1);
  assert.ok(L.x >= 16 && L.x + L.width <= 1000 - 16);
  assert.equal(L.scrolls, true);
  assert.equal(stackLayout({ count: 0, anchor: { x: 0, y: 0 }, viewport: { width: 1000, height: 600 } }).items.length, 0);
});
