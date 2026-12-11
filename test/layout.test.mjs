import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radialLayout, listLayout, ringCapacities, nearestByAngle } from '../src/core/layout.mjs';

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

test('nearestByAngle picks the item in the pointed direction', () => {
  const center = { x: 0, y: 0 };
  const { items } = radialLayout({ count: 4, center, radius: 100 });
  // Items: up, right, down, left.
  assert.equal(nearestByAngle(items, center, 0), 1);
  assert.equal(nearestByAngle(items, center, Math.PI / 2), 2);
  assert.equal(nearestByAngle(items, center, Math.PI), 3);
  assert.equal(nearestByAngle(items, center, -Math.PI / 2), 0);
});
