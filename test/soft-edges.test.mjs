import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moreOf } from '../src/ui/soft-edges.mjs';

test('a list fades only at an end where there is more', () => {
  const at = (scrollTop, clientHeight = 200, scrollHeight = 500) => moreOf({ scrollTop, clientHeight, scrollHeight });
  assert.equal(at(0), 'end');
  assert.equal(at(120), 'start end');
  assert.equal(at(300), 'start');
  assert.equal(at(298.6), 'start', 'a scaled screen stops a fraction short');
  assert.equal(at(0, 200, 200), null, 'all of it fits');
  assert.equal(at(0, 0, 0), null, 'and one that is not shown has none');
});
