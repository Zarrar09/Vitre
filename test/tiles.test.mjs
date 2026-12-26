import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, MAX_TILES, tileCells, tileArea, tileBeside, tileAreas, tileDrop, tileLayout, tileShift, moveTile, gridTracks } from '../src/core/tiles.mjs';

const covered = cells => cells.reduce((sum, c) => sum + c.rows * c.cols, 0);

test('any number of tiles up to four fills the window, both ways round (issue #49)', () => {
  for (let count = 1; count <= MAX_TILES; count++) {
    for (const stacked of [false, true]) {
      const cells = tileCells(count, stacked);
      assert.equal(cells.length, count);
      assert.equal(covered(cells), 4, `${count} tiles, stacked ${stacked}`);
    }
  }
});

test('adding a tile leaves the others where they start', () => {
  for (const stacked of [false, true]) {
    for (let count = 2; count < MAX_TILES; count++) {
      const before = tileCells(count, stacked), after = tileCells(count + 1, stacked);
      before.forEach((c, i) => assert.deepEqual([after[i].row, after[i].col], [c.row, c.col], `tile ${i} of ${count}`));
    }
  }
});

test('with four tiles, each can reach the other three places', () => {
  for (let start = 0; start < 4; start++) {
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const at = queue.pop();
      for (const direction of DIRECTIONS) {
        const to = tileBeside(tileCells(4), at, direction);
        if (to >= 0 && !seen.has(to)) { seen.add(to); queue.push(to); }
      }
    }
    assert.equal(seen.size, 4);
  }
});

test('moving a tile changes places with the one there', () => {
  assert.deepEqual(moveTile({ count: 4, index: 0, direction: 'right' }), { order: [1, 0, 2, 3], stacked: false });
  assert.deepEqual(moveTile({ count: 4, index: 0, direction: 'down' }), { order: [3, 1, 2, 0], stacked: false });
  assert.deepEqual(moveTile({ count: 3, index: 2, direction: 'left' }), { order: [2, 1, 0], stacked: false });
  assert.equal(moveTile({ count: 4, index: 0, direction: 'left' }), null);
});

test('two tiles turn from side by side to stacked and back', () => {
  assert.deepEqual(moveTile({ count: 2, index: 0, direction: 'down' }), { order: [1, 0], stacked: true });
  assert.deepEqual(moveTile({ count: 2, index: 1, direction: 'down' }), { order: [0, 1], stacked: true });
  assert.deepEqual(moveTile({ count: 2, index: 0, direction: 'right', stacked: true }), { order: [1, 0], stacked: false });
  assert.equal(moveTile({ count: 2, index: 1, direction: 'right' }), null);
});

test('a saved layout is brought into range, and a broken one is even', () => {
  assert.deepEqual(tileLayout({ x: 0.99, y: 'no' }), { x: 0.85, y: 0.5, stacked: false });
  assert.deepEqual(tileLayout(), { x: 0.5, y: 0.5, stacked: false });
  assert.equal(gridTracks(0.625), 'minmax(0, 625fr) minmax(0, 375fr)');
});

const drop = (over, at) => tileDrop({ count: 1, most: 4, layout: tileLayout(), ...over, x: at[0], y: at[1] });
const LEFT = { left: 0, top: 0, width: 0.5, height: 1 }, RIGHT = { ...LEFT, left: 0.5 };

test('a tab dropped on a page takes the half next to the nearest edge (issue #50)', () => {
  assert.deepEqual(drop({}, [0.9, 0.5]), { area: RIGHT, direction: null, onto: -1 }, 'a new tile starts on the right');
  assert.deepEqual(drop({}, [0.2, 0.5]), { area: LEFT, direction: 'left', onto: -1 });
  assert.deepEqual(drop({}, [0.5, 0.1]), { area: { left: 0, top: 0, width: 1, height: 0.5 }, direction: 'up', onto: -1 });
  assert.deepEqual(drop({}, [0.5, 0.9]), { area: { left: 0, top: 0.5, width: 1, height: 0.5 }, direction: 'down', onto: -1 });
});

test('beside other tiles it takes the free place, and without one that of the tile it is over', () => {
  const layout = tileLayout({ x: 0.6, y: 0.5 });
  const third = drop({ count: 2, layout }, [0.1, 0.1]);
  assert.deepEqual([third.onto, third.direction, third.area.left, third.area.top], [-1, null, 0.6, 0.5]);
  assert.equal(drop({ count: 4, layout }, [0.7, 0.2]).onto, 1);
  assert.equal(drop({ count: 4, layout }, [0.1, 0.9]).onto, 3);
  assert.equal(drop({ count: 2, most: 2, layout }, [0.1, 0.9]).onto, 0);
});

test('the areas of the tiles fill the window without a gap', () => {
  for (const stacked of [false, true]) for (let count = 1; count <= MAX_TILES; count++) {
    const whole = tileCells(count, stacked).map(c => tileArea(c, { x: 0.3, y: 0.7 })).reduce((sum, a) => sum + a.width * a.height, 0);
    assert.ok(Math.abs(whole - 1) < 1e-9, `${count} tiles`);
  }
});

test('a tile glides from its old place, and is never stretched to its new size (issue #303)', () => {
  const two = tileAreas(2, tileLayout()), three = tileAreas(3, tileLayout());
  assert.deepEqual(tileShift(two[0], two[1]), { x: -0.5, y: 0, scale: 1 });
  assert.deepEqual(tileShift(three[1], three[1]), { x: 0, y: 0, scale: 1 });
  const larger = tileShift(three[1], three[0]), smaller = tileShift({ left: 0, top: 0, width: 1, height: 1 }, three[2]);
  assert.ok(larger.scale >= 0.9 && larger.scale < 1);
  assert.ok(smaller.scale > 1 && smaller.scale <= 1.06);
});
