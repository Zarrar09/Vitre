import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RowGlide } from '../src/ui/row-glide.mjs';

// Rows of 40 px in a list 400 px high, as far to the left as the list is.
function setup({ rows = 5, left = 0, mode = 'full' } = {}) {
  const frames = [], moves = [];
  let measured = 0;
  const parent = {};
  const make = name => ({ name, parentElement: parent, getBoundingClientRect() {
    measured++;
    const top = list.indexOf(this) * 40;
    return { left, right: left + 200, top, bottom: top + 40 };
  } });
  const list = Array.from({ length: rows }, (_, i) => make(i));
  const win = { innerWidth: 1000, innerHeight: 400, requestAnimationFrame: fn => frames.push(fn) };
  const motion = { effective: mode, animate: (row, frames) => moves.push([row.name, frames[0].transform ?? 'pops in']) };
  const glide = new RowGlide({ area: { ownerDocument: { defaultView: win }, querySelectorAll: () => list }, rows: '.row', motion });
  return { list, moves, glide, make, draw: () => { for (const fn of frames.splice(0)) fn(); }, get measured() { return measured; } };
}

test('rows under a closed one slide up, once for all that closed before the frame', () => {
  const t = setup();
  for (let i = 0; i < 3; i++) { t.glide.hold(); t.list.splice(1, 1); }
  assert.equal(t.measured, 5, 'measured once');
  t.draw();
  assert.deepEqual(t.moves, [[4, 'translate(0px, 120px)']]);
});

test('a new row comes in from the side, and those under it make room', () => {
  const t = setup({ rows: 2 });
  t.glide.hold();
  const row = t.make('new');
  t.list.splice(1, 0, row);
  t.glide.arrive(row);
  t.draw();
  assert.deepEqual(t.moves.map(m => m[0]), ['new', 1]);
  assert.match(t.moves[0][1], /translateX/);
});

test('rows nobody can see do not move', () => {
  const away = setup({ left: -300 });
  away.glide.hold();
  away.list.splice(0, 1);
  away.draw();
  assert.deepEqual(away.moves, [], 'the sidebar is put away');

  const long = setup({ rows: 300 });
  long.glide.hold();
  long.list.splice(0, 1);
  long.draw();
  assert.ok(long.moves.length <= 15, `${long.moves.length} of 299 rows`);
});

test('with less motion rows are in their places at once, and another space brings its own', () => {
  const calm = setup({ mode: 'reduced' });
  calm.glide.hold();
  calm.list.splice(0, 1);
  calm.draw();
  assert.deepEqual(calm.moves, []);
  assert.equal(calm.measured, 0);

  const other = setup();
  other.glide.hold();
  other.list.splice(0, 1);
  other.glide.drop();
  other.draw();
  assert.deepEqual(other.moves, []);
});

test('a row that is in another list now pops in there (issue #303)', () => {
  const t = setup({ rows: 3 });
  t.glide.hold();
  const [row] = t.list.splice(2, 1);
  row.parentElement = {};
  t.list.unshift(row);
  t.draw();
  assert.deepEqual(t.moves, [[2, 'pops in'], [0, 'translate(0px, -40px)'], [1, 'translate(0px, -40px)']]);
});
