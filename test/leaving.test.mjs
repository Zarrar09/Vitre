import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Leaving } from '../src/ui/leaving.mjs';

// An element, and motion whose animations end when the test says so.
function setup({ moves = true } = {}) {
  const classes = new Set(), runs = [];
  const el = { hidden: false, classList: { add: c => classes.add(c), remove: c => classes.delete(c) } };
  const play = () => {
    if (!moves) return null;
    const run = {};
    run.finished = new Promise((resolve, reject) => { run.end = resolve; run.cancel = () => reject(new Error('cancelled')); });
    run.finished.catch(() => {});
    runs.push(run);
    return run;
  };
  return { el, classes, runs, leaving: new Leaving(el, { play }) };
}

test('what goes away takes no presses on the way, and is hidden after', async () => {
  const { el, classes, runs, leaving } = setup();
  let gone = 0;
  const done = leaving.start(() => gone++);
  assert.ok(classes.has('vt-closing'));
  assert.deepEqual([el.hidden, gone], [false, 0]);
  runs[0].end();
  await done;
  assert.deepEqual([el.hidden, gone, classes.has('vt-closing')], [true, 1, false]);
});

test('called back on its way out it stays, and takes presses again', async () => {
  const { el, classes, leaving } = setup();
  let gone = 0;
  const done = leaving.start(() => gone++);
  leaving.stop();
  await done;
  assert.deepEqual([el.hidden, gone, classes.has('vt-closing')], [false, 0, false]);
});

test('without motion it is gone at once', () => {
  const { el, classes, leaving } = setup({ moves: false });
  let gone = 0;
  leaving.start(() => gone++);
  assert.deepEqual([el.hidden, gone, classes.has('vt-closing')], [true, 1, false]);
});
