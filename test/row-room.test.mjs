import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomFor, roomInColumn } from '../src/core/row-room.mjs';

const column = Array.from({ length: 5 }, (_, i) => ({ x: 0, y: i * 38 }));
const grid = Array.from({ length: 6 }, (_, i) => ({ x: (i % 4) * 58, y: Math.floor(i / 4) * 54 }));
const ys = ways => ways.map(way => way.y);

test('rows between the old place and the new one step aside by one (issue #303)', () => {
  assert.deepEqual(ys(roomFor(column, 1, 3)), [0, 76, -38, -38, 0]);
  assert.deepEqual(ys(roomFor(column, 3, 0)), [38, 38, 38, -114, 0]);
  assert.deepEqual(ys(roomFor(column, 2, 2)), [0, 0, 0, 0, 0], 'held over its own place, nothing moves');
  assert.deepEqual(ys(roomFor(column, 0, 4)), [152, -38, -38, -38, -38], 'to the end');
});

test('in a grid a tile at the end of a row goes round to the next', () => {
  const ways = roomFor(grid, 5, 3);
  assert.deepEqual(ways[3], { x: -174, y: 54 });
  assert.deepEqual(ways[4], { x: 58, y: 0 });
  assert.deepEqual(ways[5], { x: 116, y: -54 });
  assert.deepEqual(ways[0], { x: 0, y: 0 });
});

test('in a column of things of any height each goes by what the held one takes up', () => {
  const boxes = [{ y: 0, height: 34 }, { y: 42, height: 34 }, { y: 84, height: 2 }, { y: 94, height: 50 }];
  assert.deepEqual(roomInColumn(boxes, 3, 0), [58, 58, 58, -94], 'a tall one goes to the top');
  assert.deepEqual(roomInColumn(boxes, 0, 1), [42, -42, 0, 0], 'and one down past the next');
  assert.deepEqual(roomInColumn(boxes, 1, 1), [0, 0, 0, 0]);
  assert.deepEqual(roomInColumn([{ y: 9, height: 34 }], 0, 0), [0]);
});
