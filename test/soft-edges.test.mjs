import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moreOf, reachOf } from '../src/ui/soft-edges.mjs';

test('a list fades only at an end where there is more', () => {
  const at = (scrollTop, clientHeight = 200, reach = 500) => moreOf({ scrollTop, clientHeight, reach });
  assert.equal(at(0), 'end');
  assert.equal(at(120), 'start end');
  assert.equal(at(300), 'start');
  assert.equal(at(298.6), 'start', 'a scaled screen stops a fraction short');
  assert.equal(at(0, 200, 200), null, 'all of it fits');
  assert.equal(at(0, 0, 0), null, 'and one that is not shown has none');
});

test('how far the rows go is asked of the last one that shows, by the layout', () => {
  const list = { offsetTop: 40, clientTop: 1 };
  const reach = last => reachOf({ ...list, lastElementChild: last });
  assert.equal(reach({ offsetTop: 141, offsetHeight: 36, offsetParent: {} }), 136, 'both are measured from the same box');
  const placed = { clientTop: 1, lastElementChild: { offsetTop: 100, offsetHeight: 36 } };
  placed.lastElementChild.offsetParent = placed;
  assert.equal(reachOf(placed), 136, 'or the row from the list itself');
  const shown = placed.lastElementChild;
  placed.lastElementChild = { offsetHeight: 0, previousElementSibling: shown };
  assert.equal(reachOf(placed), 136, 'a hidden one does not count');
  assert.equal(reach(null), 0);
});
