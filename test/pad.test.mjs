import test from 'node:test';
import assert from 'node:assert/strict';
import { Nib, boundsOf, changedPart, erase, itemsIn, itemAt, moved, pack, unpack } from '../src/core/ink.mjs';
import { Pad } from '../src/core/pad.mjs';
import { PadKit } from '../src/core/pad-kit.mjs';
import { fitBox, pullBox } from '../src/core/window-box.mjs';
import { MemoryDocuments, MemoryPrefs } from '../src/core/host.mjs';

const line = (x1, y1, x2, y2, n = 2, more = {}) => ({
  kind: 'stroke', pen: 'pen', colour: 'ink', size: 4, ...more,
  points: Array.from({ length: n }, (_, i) => [x1 + ((x2 - x1) * i) / (n - 1), y1 + ((y2 - y1) * i) / (n - 1), 1]).flat(),
});
const xs = stroke => stroke.points.filter((_, i) => i % 3 === 0);

test('ink follows the hand, smoother than it was, and ends where it did', () => {
  const nib = new Nib({ swells: false });
  nib.add(0, 0, { time: 0 });
  for (let i = 1; i <= 50; i++) nib.add(i * 4, i % 2 ? 2 : -2, { time: i * 8 });
  const points = nib.end(200, 0), ys = points.filter((_, i) => i % 3 === 1).slice(5, -1);
  assert.ok(Math.max(...ys.map(Math.abs)) < 1.3, 'a shaking hand shakes less');
  assert.deepEqual(points.slice(-3), [200, 0, 1]);
  const still = new Nib({ swells: false });
  still.add(5, 5, { time: 0 });
  assert.equal(still.add(5.4, 5.1, { time: 8 }), false, 'standing still adds nothing');
  assert.equal(still.count, 1);
});

test('a pen swells with pressure, and with a mouse it thins with speed', () => {
  const last = steps => { const nib = new Nib({ swells: true }); steps.forEach(([x, options], i) => nib.add(x, 0, { time: i * 10, ...options })); return nib.points.at(-1); };
  const many = (step, options) => last(Array.from({ length: 30 }, (_, i) => [i * step, options]));
  assert.ok(many(5, { pressure: 0.9 }) > many(5, { pressure: 0.2 }) + 0.6);
  assert.ok(many(4, {}) > many(40, {}) + 0.3);
});

test('the eraser cuts a stroke where it went, between its points too', () => {
  const long = line(0, 100, 300, 100), other = line(0, 300, 300, 300);
  const { items: left, part } = erase([long, other], { x: 150, y: 80 }, { x: 150, y: 120 }, 10);
  assert.equal(left.length, 3);
  assert.equal(left[2], other, 'what it did not touch is the same');
  assert.ok(Math.abs(Math.max(...xs(left[0])) - 140) < 2);
  assert.ok(Math.abs(Math.min(...xs(left[1])) - 160) < 2);
  assert.deepEqual(part, boundsOf(long), 'its only piece looks different');
  const fine = erase([line(0, 100, 300, 100, 61)], { x: 150, y: 80 }, { x: 150, y: 120 }, 10).part;
  assert.ok(fine.x > 120 && fine.r < 180, 'of a stroke of many only those beside the eraser');
  assert.equal(erase([long], { x: 150, y: 130 }, { x: 180, y: 130 }, 10), null, 'it touched nothing');
  assert.deepEqual(erase([line(148, 100, 152, 100)], { x: 150, y: 100 }, { x: 150, y: 100 }, 10).items, []);
});

test('a loop chooses what it goes around, a press what is in front', () => {
  const a = line(10, 10, 60, 10, 6), b = line(200, 10, 400, 10, 6), words = { kind: 'text', colour: 'ink', x: 20, y: 30, w: 40, h: 24, text: 'hi' };
  const loop = [[0, 0], [100, 0], [100, 60], [0, 60]];
  assert.deepEqual(itemsIn([a, b, words], loop), [a, words]);
  assert.equal(itemAt([a, words, b], 300, 14), b);
  assert.equal(itemAt([a, words, b], 300, 40), null);
});

test('things move and grow from a place that stays', () => {
  const big = moved(line(10, 10, 20, 10), 5, 0, 2, { x: 10, y: 10 });
  assert.deepEqual(big.points, [15, 10, 1, 35, 10, 1]);
  assert.equal(big.size, 8);
  assert.deepEqual(moved({ kind: 'picture', src: 'p', x: 0, y: 0, w: 10, h: 5 }, 1, 2), { kind: 'picture', src: 'p', x: 1, y: 2, w: 10, h: 5 });
});

test('only the part that changed is drawn again', () => {
  const a = line(10, 10, 60, 10), b = line(200, 200, 240, 200);
  assert.deepEqual(changedPart([a], [a, b]), boundsOf(b));
  assert.equal(changedPart([a], [a]), null);
});

test('a stroke comes back as it was, to a tenth', () => {
  const drawn = { ...line(10.04, 700.26, 33.3, 5), colour: '#ff0000' };
  drawn.points[2] = 0.734;
  const back = unpack(JSON.parse(JSON.stringify(pack(drawn))));
  assert.deepEqual(back, { ...drawn, points: [10, 700.3, 0.73, 33.3, 5, 1] });
});

const padOf = async (store = new MemoryDocuments(), options = {}) => {
  let n = 0;
  const pad = new Pad({ store, makeId: () => `${options.name ?? 'p'}${++n}`, ...options });
  await pad.open();
  return { pad, store };
};

test('what is on the pad is there again, page by page', async () => {
  const { pad, store } = await padOf();
  const a = line(0, 0, 10, 10), b = line(5, 5, 50, 50);
  pad.add(a);
  await pad.newPage();
  assert.deepEqual(pad.place, { at: 1, count: 2 });
  pad.add(b);
  pad.setPaper('squares');
  await pad.flush();
  const { pad: again } = await padOf(store, { name: 'q' });
  assert.deepEqual([again.place, again.items, again.paper], [{ at: 1, count: 2 }, [b], 'squares']);
  await again.go(0);
  assert.deepEqual(again.items, [a]);
});

test('a new page is not another empty one', async () => {
  const { pad } = await padOf();
  await pad.newPage();
  await pad.newPage();
  assert.equal(pad.place.count, 1);
  pad.add(line(0, 0, 9, 9));
  await pad.newPage();
  await pad.go(0);
  await pad.newPage();
  assert.deepEqual(pad.place, { at: 1, count: 2 });
});

test('steps are undone and done again, each page its own', async () => {
  const { pad } = await padOf();
  const a = line(0, 0, 10, 0), b = line(0, 5, 10, 5);
  pad.add(a); pad.add(b);
  pad.change([a]); pad.change([], { join: true });
  pad.undo();
  assert.deepEqual(pad.items, [a, b], 'one pass of the eraser is one step');
  pad.undo(); pad.undo(); pad.undo();
  assert.deepEqual([pad.items, pad.canUndo, pad.canRedo], [[], false, true]);
  pad.redo();
  assert.deepEqual(pad.items, [a]);
  pad.add(b);
  assert.equal(pad.canRedo, false);
  await pad.newPage();
  assert.equal(pad.canUndo, false);
});

test('only what changed is written, and pictures nobody has go', async () => {
  const { pad, store } = await padOf();
  pad.add(line(0, 0, 10, 0));
  const src = await pad.addPicture('data:image/png;base64,AA');
  pad.add({ kind: 'picture', src, x: 0, y: 0, w: 10, h: 10 });
  await pad.newPage();
  pad.add(line(0, 0, 10, 0));
  await pad.flush();
  const wrote = [], write = store.write.bind(store);
  store.write = (name, value) => { wrote.push(name); return write(name, value); };
  pad.add(line(3, 3, 10, 0));
  await pad.flush();
  assert.deepEqual(wrote.sort(), [`page-${pad.pageId}`, 'pages'].sort());
  assert.equal(await pad.picture(src), 'data:image/png;base64,AA');
  await pad.go(0);
  pad.change(pad.items.slice(0, 1));
  await pad.flush();
  assert.ok((await store.names()).includes(src), 'kept while it can be undone');
  await padOf(store, { name: 'q' });
  await new Promise(r => setTimeout(r, 0));
  assert.ok(!(await store.names()).includes(src));
});

test('a removed page takes its files with it, and the last one is only emptied', async () => {
  const { pad, store } = await padOf();
  pad.add(line(0, 0, 10, 0));
  await pad.newPage();
  pad.add(line(1, 1, 10, 0));
  await pad.flush();
  await pad.removePage();
  assert.deepEqual([pad.place, pad.items.length], [{ at: 0, count: 1 }, 1]);
  await pad.removePage();
  await pad.flush();
  assert.deepEqual([pad.place, pad.items], [{ at: 0, count: 1 }, []]);
  assert.deepEqual((await store.names()).filter(n => n.startsWith('page-')), []);
});

test('the note of before is the first thing on it, once', async () => {
  const { pad, store } = await padOf(undefined, { first: () => [{ kind: 'text', colour: 'ink', x: 0, y: 0, w: 40, h: 24, text: 'milk' }] });
  assert.equal(pad.items[0].text, 'milk');
  await pad.flush();
  const { pad: again } = await padOf(store, { first: () => [line(0, 0, 9, 9)] });
  assert.deepEqual(again.items, pad.items);
});

test('pages are found again when the list of them is lost', async () => {
  const { pad, store } = await padOf();
  pad.add(line(0, 0, 10, 0));
  await pad.newPage();
  pad.add(line(0, 0, 20, 0));
  await pad.flush();
  await store.remove('pages');
  const { pad: again } = await padOf(store, { name: 'q' });
  assert.equal(again.place.count, 2);
  assert.equal(again.items.length, 1);
});

test('what is drawn before the page was read is kept, and joins what is there', async () => {
  const store = new MemoryDocuments();
  const before = new Pad({ store });
  await before.open();
  before.setPaper('dots');
  before.add(line(0, 0, 10, 0));
  await before.flush();
  // The disk is busy: nothing is read until it is let go.
  let letGo;
  const held = new Promise(r => { letGo = r; }), slow = {
    read: async name => { await held; return store.read(name); }, names: async () => { await held; return store.names(); },
    write: (name, value) => store.write(name, value), remove: name => store.remove(name),
  };
  const pad = new Pad({ store: slow }), opening = pad.open();
  pad.add(line(0, 20, 10, 20));
  pad.add(line(0, 40, 10, 40));
  assert.equal(pad.items.length, 2, 'it is on the sheet at once');
  const kept = pad.flush();             // closed before it was read
  assert.deepEqual((await store.read('pages')).ids, [before.pageId], 'the list of pages was not written over');
  letGo();
  await Promise.all([opening, kept]);
  assert.deepEqual([pad.items.length, pad.paper, pad.pageId], [3, 'dots', before.pageId]);
  assert.equal((await store.read(`page-${pad.pageId}`)).items.length, 3);
  pad.undo();
  assert.equal(pad.items.length, 1);
});

test('the kit keeps a colour and a thickness for each tool', () => {
  const prefs = new MemoryPrefs(), kit = new PadKit({ prefs });
  let changes = 0;
  kit.on('change', () => changes++);
  kit.colour('red'); kit.nextStep();
  kit.pick('eraser'); kit.colour('green');
  assert.deepEqual([kit.colourOf(), kit.stepOf(), kit.colourOf('pen'), kit.stepOf('pen')], [null, 1, 'red', 2]);
  kit.pick('select'); kit.nextStep();
  assert.equal(changes, 4, 'what a tool does not have cannot change');
  const again = new PadKit({ prefs });
  assert.deepEqual([again.tool, again.colourOf('pen'), again.colourOf('highlighter')], ['select', 'red', 'yellow']);
});

test('a window stays in the room it has, and the edge across from the one pulled stays put', () => {
  const room = { w: 1000, h: 700 }, min = { w: 300, h: 200 };
  assert.deepEqual(fitBox({ x: 900, y: -50, w: 400, h: 300 }, room, min), { x: 592, y: 8, w: 400, h: 300 });
  assert.deepEqual(fitBox({ x: 0, y: 0, w: 2000, h: 2000 }, room, min), { x: 8, y: 8, w: 984, h: 684 });
  assert.deepEqual(fitBox({ x: 0, y: 0, w: 400, h: 300 }, { w: 250, h: 150 }, min), { x: 8, y: 8, w: 234, h: 134 }, 'a small room goes before the smallest size');
  const box = { x: 100, y: 100, w: 400, h: 300 };
  assert.deepEqual(pullBox(box, 'nw', 50, -20, room, min), { x: 150, y: 80, w: 350, h: 320 });
  assert.deepEqual(pullBox(box, 'w', 500, 0, room, min), { x: 200, y: 100, w: 300, h: 300 });
  assert.deepEqual(pullBox(box, 'se', 9999, 9999, room, min), { x: 100, y: 100, w: 892, h: 592 });
});
