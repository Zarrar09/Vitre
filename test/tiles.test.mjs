import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, MAX_TILES, tileCells, tileBeside, tileLayout, moveTile, gridTracks } from '../src/core/tiles.mjs';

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
