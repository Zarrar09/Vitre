import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectTidy, Tidier } from '../src/core/tidy.mjs';

const process = (id, mb, extra = {}) => ({ id, mb, isSeen: false, isBusy: false, ...extra });

test('a process that somebody sees or hears is left alone, and one with little to give', () => {
  const all = [process('browser', 290, { isSeen: true }), process('front', 300, { isSeen: true }), process('plays', 200, { isBusy: true }), process('back', 120), process('blocker', 240), process('small', 20)];
  assert.deepEqual(selectTidy(all, { marks: new Map(), isAway: false }), ['back', 'blocker']);
  // With nobody there, those that are only seen may be asked as well.
  assert.deepEqual(selectTidy(all, { marks: new Map(), isAway: true }), ['browser', 'front', 'back', 'blocker']);
});

test('a process is asked again only once it has grown', () => {
  const marks = new Map([['a', 100], ['b', 100], ['c', 45]]);
  assert.deepEqual(selectTidy([process('a', 118), process('b', 121), process('c', 58)], { marks, isAway: false }), ['b']);
});

// Time that goes when it is told to.
function clock() {
  const due = new Map(); let id = 0;
  return {
    setTimeout: (run, ms) => { due.set(++id, { run, ms }); return id; },
    clearTimeout: which => { due.delete(which); },
    waits: () => [...due.values()].map(({ ms }) => ms),
    async pass(ms) { for (const [which, timer] of [...due]) if (timer.ms === ms) { due.delete(which); timer.run(); } await new Promise(done => setImmediate(done)); },
  };
}

function world() {
  const held = new Map([['front', 300], ['back', 200]]), asked = []; let tell = null;
  const processes = {
    list: async () => [...held].map(([id, mb]) => process(id, mb, { isSeen: id === 'front' })),
    tidy: async id => { asked.push(id); held.set(id, held.get(id) * 0.7); },
    onAway: (ms, fn) => { tell = fn; return () => { tell = null; }; },
  };
  return { held, asked, processes, away: is => tell(is), listens: () => !!tell };
}

test('it asks after the start, then when there is something to give, and stops when it is over', async () => {
  const time = clock(), { held, asked, processes, listens } = world(), tidier = new Tidier({ processes, timers: time });
  assert.deepEqual(time.waits(), [75_000]);
  await time.pass(75_000);
  await time.pass(4000);
  assert.deepEqual(asked, ['back']);
  assert.deepEqual(time.waits(), [240_000]);
  await time.pass(240_000);
  assert.deepEqual(asked, ['back'], 'it did not grow');
  held.set('back', 260);
  await time.pass(240_000);
  assert.deepEqual(asked, ['back', 'back']);
  tidier.dispose();
  await time.pass(4000);
  assert.deepEqual(time.waits(), []);
  assert.equal(listens(), false);
});

test('with nobody there it asks all of them once, and rests until somebody is back', async () => {
  const time = clock(), { asked, processes, away } = world(), tidier = new Tidier({ processes, timers: time });
  away(true);
  await time.pass(0);
  await time.pass(4000);
  assert.deepEqual(asked, ['front', 'back']);
  assert.deepEqual(time.waits(), []);
  away(false);
  assert.deepEqual(time.waits(), [240_000]);
  tidier.dispose();
});
