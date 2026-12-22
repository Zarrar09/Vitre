import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EndWatch } from '../src/ui/end-watch.mjs';

function setup() {
  const calls = [];
  let near = 0, deliver = null;
  class IntersectionObserver {
    constructor(fn, options) { deliver = looks => fn(looks.map(isIntersecting => ({ isIntersecting }))); calls.push(options.rootMargin); }
    observe() { calls.push('observe'); }
    unobserve() { calls.push('unobserve'); }
    disconnect() { calls.push('disconnect'); }
  }
  const end = { ownerDocument: { defaultView: { IntersectionObserver } } };
  const watch = new EndWatch({ end, root: {}, ahead: '600px', onNear: () => near++ });
  return { watch, calls, look: (...looks) => { near = 0; deliver(looks); return near; } };
}

test('the end is near by the newest look, when several come at once (issue #194)', () => {
  const { look } = setup();
  assert.equal(look(true), 1);
  assert.equal(look(false), 0);
  assert.equal(look(false, true), 1, 'out of view, then in view');
  assert.equal(look(true, false), 0, 'gone again');
});

test('a new part has the end looked at again', () => {
  const { watch, calls } = setup();
  watch.again();
  watch.stop();
  assert.deepEqual(calls, ['0px 0px 600px 0px', 'observe', 'unobserve', 'observe', 'disconnect']);
});
