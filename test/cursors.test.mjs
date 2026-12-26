import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CURSOR_NAMES, CURSOR_PIXELS, CURSOR_SIZES, encodeCursor } from '../src/core/cursors.mjs';
import { CURSOR_SHAPES, OUTLINES, PIXELS } from '../src/ui/cursor-shapes.mjs';
import { CursorSet } from '../src/ui/cursor-set.mjs';
import { Settings } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

const RED = [255, 0, 0, 255], CLEAR = [0, 0, 0, 0];

test('a cursor file holds its sizes, the point that points and the pixels from the bottom up', () => {
  // Red at the top left, the rest clear.
  const square = (size, hot) => ({ size, hot, data: new Uint8ClampedArray([...RED, ...Array(size * size - 1).fill(CLEAR).flat()]) });
  const bytes = encodeCursor([square(32, [3, 4]), square(40, [5, 6])]), view = new DataView(bytes.buffer);
  assert.deepEqual([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)], [0, 2, 2], 'a cursor of two images');
  const entry = i => ({ side: bytes[6 + 16 * i], hot: [view.getUint16(10 + 16 * i, true), view.getUint16(12 + 16 * i, true)], length: view.getUint32(14 + 16 * i, true), at: view.getUint32(18 + 16 * i, true) });
  assert.deepEqual(entry(0), { side: 32, hot: [3, 4], length: 40 + 32 * 32 * 4 + 4 * 32, at: 38 });
  assert.deepEqual(entry(1), { side: 40, hot: [5, 6], length: 40 + 40 * 40 * 4 + 8 * 40, at: 38 + entry(0).length });
  assert.equal(bytes.length, entry(1).at + entry(1).length);
  assert.equal(view.getInt32(38 + 8, true), 64, 'the height counts the mask too');
  const lastRow = 38 + 40 + 31 * 32 * 4;
  assert.deepEqual([...bytes.slice(lastRow, lastRow + 8)], [0, 0, 255, 255, 0, 0, 0, 0], 'the top row comes last, as blue, green, red, alpha');
  const mask = 38 + 40 + 32 * 32 * 4;
  assert.equal(bytes[mask + 31 * 4], 0x7f, 'only the red pixel is not masked out');
  assert.equal(bytes[mask], 0xff);
});

test('every shape is drawn in both ways, and the engine asks for it by that name', () => {
  assert.deepEqual(Object.keys(PIXELS).sort(), [...CURSOR_SHAPES].sort());
  const patch = readFileSync(new URL('../engine/patches/0005-picked-cursors.patch', import.meta.url), 'utf8');
  const asked = [...patch.matchAll(/return L"([\w-]+)"/g)].map(m => m[1]);
  assert.deepEqual(asked.sort(), [...CURSOR_SHAPES].sort());
  for (const [name, { art, hot }] of Object.entries(PIXELS)) {
    assert.ok(art.length <= 14 && art[0].length <= 14, `${name} fits`);
    assert.ok(art.every(row => row.length === art[0].length && /^[ob.]+$/.test(row)), `${name} is even`);
    assert.ok(hot[0] < art[0].length && hot[1] < art.length, `${name} points inside itself`);
  }
  for (const { hot } of Object.values(OUTLINES)) assert.ok(hot.every(v => v >= 0 && v < 24));
});

test('every size a cursor can have on a usual screen is in the file, and no larger than it may be', () => {
  for (const side of Object.values(CURSOR_SIZES)) for (const scale of [1, 2]) assert.ok(CURSOR_PIXELS.includes(side * scale), `${side} at ${scale}`);
  assert.ok(Math.max(...CURSOR_PIXELS) <= 128);
});

// A canvas that draws nothing, which is enough to see what is asked of the host.
function setup(values = {}) {
  const settings = new Settings(new MemoryPrefs(), SCHEMA), log = [];
  for (const [k, v] of Object.entries(values)) settings.set(k, v);
  const ctx = new Proxy({}, { get: (_, k) => (k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}), set: () => true });
  const cursors = {
    current: null,
    async use(name, draw) { log.push(`use ${name}`); await null; this.current = name; this.files = draw(); },
    async clear() { log.push('clear'); this.current = null; },
    resize(px) { this.px = px; },
  };
  globalThis.Path2D ??= class {};
  return { settings, cursors, log, set: new CursorSet({ settings, cursors, doc: { createElementNS: () => ({ getContext: () => ctx }) } }) };
}

test('the system cursor stays until another is picked, and comes back', async () => {
  const { settings, cursors, log, set } = setup();
  await set.apply();
  assert.ok(log.every(l => l === 'clear'));
  settings.set('appearance.cursor', 'black');
  await set.apply();
  assert.equal(cursors.current, 'black-1');
  assert.deepEqual([...cursors.files.keys()], CURSOR_SHAPES);
  assert.equal(log.filter(l => l.startsWith('use')).length, 1, 'drawn once');
  settings.set('appearance.cursorSize', 'large');
  assert.equal(cursors.px, 48);
  settings.set('appearance.cursor', 'system');
  await set.apply();
  assert.equal(cursors.current, null);
});

test('of several picks in a row the last one stays, and only a look in the accent follows it', async () => {
  const { settings, cursors, log, set } = setup();
  settings.set('appearance.cursor', 'black');
  settings.set('appearance.cursor', 'pixel');
  settings.set('appearance.cursor', 'dot');
  await set.apply();
  assert.equal(cursors.current, 'dot-5e5ce6-1');
  settings.set('appearance.accent', '#ff375f');
  await set.apply();
  assert.equal(cursors.current, 'dot-ff375f-1');
  settings.set('appearance.cursor', 'white');
  await set.apply();
  log.length = 0;
  settings.set('appearance.accent', '#0a84ff');
  await set.apply();
  assert.deepEqual(log, []);
  assert.ok(Object.keys(CURSOR_NAMES).includes('white'));
});
