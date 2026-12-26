// Where the tiles of a split window go (issue #49). Pure layout: which cell of a two by two grid
// each tile fills, and what moving one does. The browser's side is in src/hosts/firefox/tiles.mjs.
//
//   side by side          stacked
//   2: 0 1                0 / 1
//   3: 0 1 / 0 2          0 0 / 1 2
//   4: 0 1 / 3 2          0 3 / 1 2
//
// Tiles run around the window, so adding one only divides the tile next to it and no other jumps.

export const MAX_TILES = 4;
export const DIRECTIONS = ['left', 'right', 'up', 'down'];

const EVEN = 0.5;
const NARROWEST = 0.15;   // of the window, so a tile never gets too small to use

// Cells as { row, col, rows, cols }, counted from 1.
const cell = (row, col, rows = 1, cols = 1) => ({ row, col, rows, cols });
const SIDE_BY_SIDE = {
  1: [cell(1, 1, 2, 2)],
  2: [cell(1, 1, 2, 1), cell(1, 2, 2, 1)],
  3: [cell(1, 1, 2, 1), cell(1, 2), cell(2, 2)],
  4: [cell(1, 1), cell(1, 2), cell(2, 2), cell(2, 1)],
};
const turned = c => cell(c.col, c.row, c.cols, c.rows);

export function tileCells(count, stacked = false) {
  const cells = SIDE_BY_SIDE[count] ?? [];
  return stacked ? cells.map(turned) : cells;
}

// A cell as a CSS grid-area.
export const gridArea = c => `${c.row} / ${c.col} / span ${c.rows} / span ${c.cols}`;

// The share of the window the first column (x) and the first row (y) take, and which way two
// tiles are placed.
export function tileLayout({ x, y, stacked } = {}) {
  return { x: share(x), y: share(y), stacked: stacked === true };
}

const share = v => (Number.isFinite(v) ? Math.min(1 - NARROWEST, Math.max(NARROWEST, v)) : EVEN);

// grid-template values for a share. Whole numbers, as shares below 1fr would not fill the window.
export const gridTracks = v => `minmax(0, ${Math.round(v * 1000)}fr) minmax(0, ${Math.round((1 - v) * 1000)}fr)`;

const overlaps = (from, size, otherFrom, otherSize) => from < otherFrom + otherSize && otherFrom < from + size;

// The tile next to this one in a direction, or -1.
export function tileBeside(cells, index, direction) {
  const me = cells[index];
  if (!me) return -1;
  return cells.findIndex(c => {
    if (direction === 'left') return c.col + c.cols === me.col && overlaps(me.row, me.rows, c.row, c.rows);
    if (direction === 'right') return c.col === me.col + me.cols && overlaps(me.row, me.rows, c.row, c.rows);
    if (direction === 'up') return c.row + c.rows === me.row && overlaps(me.col, me.cols, c.col, c.cols);
    return c.row === me.row + me.rows && overlaps(me.col, me.cols, c.col, c.cols);
  });
}

// Moves a tile: it changes places with the one there. Two tiles side by side moved up or down
// are stacked instead, and the other way round. Returns { order, stacked }, where order lists the
// old places in their new order, or null when there is nowhere to go.
export function moveTile({ count, index, direction, stacked = false }) {
  const order = Array.from({ length: count }, (_, i) => i);
  const swap = (a, b) => { [order[a], order[b]] = [order[b], order[a]]; };
  const other = tileBeside(tileCells(count, stacked), index, direction);
  if (other >= 0) {
    swap(index, other);
    return { order, stacked };
  }
  const across = direction === 'up' || direction === 'down';
  if (count !== 2 || across === stacked) return null;
  const place = direction === 'up' || direction === 'left' ? 0 : 1;
  if (index !== place) swap(0, 1);
  return { order, stacked: !stacked };
}

// Where a tab that is dropped on the pages goes. x and y: the point, as shares of the window.
// Over a page of its own it takes the half next to the nearest edge; beside others it takes the
// next free place, and when there is none the place of the tile it is over.
// Returns { area, direction, onto }: the part of the window it fills, which way to move the new
// tile once it is there, or null, and the tile it takes the place of, or -1.
export function tileDrop({ count, most, layout, x, y }) {
  if (count === 1) {
    const [direction] = Object.entries({ left: x, right: 1 - x, up: y, down: 1 - y }).sort((a, b) => a[1] - b[1])[0];
    const stacked = direction === 'up' || direction === 'down', first = direction === 'left' || direction === 'up';
    return { area: tileArea(tileCells(2, stacked)[first ? 0 : 1], tileLayout()), direction: direction === 'right' ? null : direction, onto: -1 };
  }
  if (count < most) return { area: tileArea(tileCells(count + 1, layout.stacked)[count], layout), direction: null, onto: -1 };
  const areas = tileAreas(count, layout);
  const onto = areas.findIndex(a => x >= a.left && x <= a.left + a.width && y >= a.top && y <= a.top + a.height);
  return { area: areas[Math.max(0, onto)], direction: null, onto: Math.max(0, onto) };
}

// The parts of the window that all tiles fill, in order.
export const tileAreas = (count, layout) => tileCells(count, layout.stacked).map(cell => tileArea(cell, layout));

// How a tile that was somewhere else starts on its way: how far its middle is from its new place,
// as shares of the window, and how large it is. A page is not stretched, so where the size changes
// it only starts a little larger or smaller.
export function tileShift(from, to) {
  const middle = (at, size) => at + size / 2, size = Math.sqrt((from.width * from.height) / (to.width * to.height));
  return {
    x: middle(from.left, from.width) - middle(to.left, to.width),
    y: middle(from.top, from.height) - middle(to.top, to.height),
    scale: Math.min(1.06, Math.max(0.9, size)),
  };
}

// The part of the window a cell fills, as shares of it.
export function tileArea({ row, col, rows, cols }, { x, y }) {
  const along = (from, size, share) => (size === 2 ? [0, 1] : from === 1 ? [0, share] : [share, 1 - share]);
  const [left, width] = along(col, cols, x), [top, height] = along(row, rows, y);
  return { left, top, width, height };
}
