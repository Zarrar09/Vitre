import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectUnloads, nextCheckDelay, isProtected, roomFor, UnloadScheduler } from '../src/core/unload.mjs';
import { createMockHost } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { Settings } from '../src/core/settings.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

const MIN = 60_000;
const tab = (id, lastAccessed, extra = {}) => ({
  id, lastAccessed, active: false, pinned: false, discarded: false, audible: false, sharing: '', ...extra,
});

test('idle tabs past the limit are unloaded oldest first', () => {
  const tabs = [tab('a', 0), tab('b', 50 * MIN), tab('c', 10 * MIN), tab('d', 100 * MIN, { active: true })];
  assert.deepEqual(selectUnloads(tabs, { now: 100 * MIN, unloadAfterMs: 20 * MIN }), ['a', 'c', 'b']);
});

test('every protection rule holds', () => {
  const old = 0, now = 1000 * MIN;
  const tabs = [
    tab('active', old, { active: true }),
    tab('audio', old, { audible: true }),
    tab('cam', old, { sharing: 'camera' }),
    tab('loading', old, { loading: true }),
    tab('pinned', old, { pinned: true }),
    tab('plain', old),
  ];
  assert.deepEqual(selectUnloads(tabs, { now, unloadAfterMs: MIN }), ['plain']);
  assert.deepEqual(selectUnloads(tabs, { now, unloadAfterMs: MIN, protectPinned: false }), ['pinned', 'plain']);
  assert.equal(isProtected(tab('x', 0, { pinned: true }), { protectPinned: false }), false);
});

test('already unloaded tabs are skipped', () => {
  assert.deepEqual(selectUnloads([tab('a', 0, { discarded: true })], { now: 99 * MIN, unloadAfterMs: MIN }), []);
});

test('max loaded unloads least recently used fresh tabs', () => {
  const tabs = [tab('a', 1), tab('b', 2), tab('c', 3), tab('d', 4, { active: true }), tab('e', 5, { audible: true })];
  // 5 loaded, limit 3: two must go, protected d and e stay.
  assert.deepEqual(selectUnloads(tabs, { now: 10, unloadAfterMs: 20 * MIN, maxLoaded: 3 }), ['a', 'b']);
  // Limit lower than protected count unloads everything it may.
  assert.deepEqual(selectUnloads(tabs, { now: 10, unloadAfterMs: 20 * MIN, maxLoaded: 1 }), ['a', 'b', 'c']);
  assert.deepEqual(selectUnloads(tabs, { now: 10, unloadAfterMs: 20 * MIN, maxLoaded: 0 }), []);
});

test('the tabs in use stay loaded, also when there are more of them than there is room for', () => {
  const now = 100 * MIN, limits = { now, unloadAfterMs: 20 * MIN, maxLoaded: 2, freshMs: 5 * MIN };
  const tabs = [tab('old', now - 9 * MIN), tab('a', now - 4 * MIN), tab('b', now - 2 * MIN), tab('c', now - MIN), tab('d', now, { active: true })];
  assert.deepEqual(selectUnloads(tabs, limits), ['old']);
  assert.equal(nextCheckDelay(tabs.slice(1), limits), MIN, 'looked at again once one is not fresh');
  assert.equal(nextCheckDelay(tabs.slice(3), limits), 19 * MIN, 'with room for all, only once one is idle');
});

test('there is room for more tabs on a computer with more memory', () => {
  assert.deepEqual([2, 4, 7.9, 15.8, 31.9, 63.7].map(roomFor), [10, 10, 20, 40, 80, 160]);
});

test('going round a dozen tabs loads none of them again', async () => {
  let now = 0;
  const host = createMockHost({ now: () => now, platform: 'linux' });
  const model = new TabModel(host.tabs), settings = new Settings(host.prefs, SCHEMA);
  const ids = Array.from({ length: 24 }, (_, i) => host.tabs.open({ url: `https://${i}.example/` }));
  const sched = new UnloadScheduler({ model, settings, memory: 4, now: () => now, timers: { setTimeout: () => 1, clearTimeout() {} } });
  for (let round = 0; round < 3; round++) for (const id of ids.slice(12)) { now += 5000; host.tabs.activate(id); await sched.run(); }
  assert.ok(ids.slice(12).every(id => !host.tabs.get(id).discarded));
  assert.ok(ids.slice(0, 12).every(id => !host.tabs.get(id).discarded), 'nor is any other in the first minutes');
  now += 3 * MIN;
  await sched.run();
  assert.equal(ids.filter(id => host.tabs.get(id).discarded).length, 12, 'those left alone go, once they are no longer fresh');
  settings.set('memory.maxLoaded', 3);
  await sched.run();
  assert.equal(ids.filter(id => !host.tabs.get(id).discarded).length, 3, 'a number someone chose holds at once');
  sched.dispose();
});

test('nextCheckDelay finds the next tab to go idle', () => {
  const tabs = [tab('a', 0), tab('b', 5 * MIN), tab('c', 0, { active: true })];
  assert.equal(nextCheckDelay(tabs, { now: 10 * MIN, unloadAfterMs: 20 * MIN }), 10 * MIN);
  assert.equal(nextCheckDelay([tab('c', 0, { active: true })], { now: 0, unloadAfterMs: MIN }), null);
  assert.equal(nextCheckDelay([tab('a', 0)], { now: 99 * MIN, unloadAfterMs: MIN }), 1000);
});

test('scheduler uses one timer and unloads on time', async () => {
  let now = 0;
  const timers = { t: null, setTimeout(fn, ms) { this.t = { fn, at: now + ms }; return 1; }, clearTimeout() { this.t = null; } };
  const host = createMockHost({ now: () => now, platform: 'linux' });
  const model = new TabModel(host.tabs);
  const settings = new Settings(host.prefs, SCHEMA);
  const a = host.tabs.open({ url: 'a' });
  const b = host.tabs.open({ url: 'b' });
  const sched = new UnloadScheduler({ model, settings, now: () => now, timers });
  assert.equal(timers.t.at, 20 * MIN, 'a went idle at 0 when b opened');
  now = timers.t.at;
  timers.t.fn();
  assert.equal(host.tabs.get(a).discarded, true);
  assert.equal(host.tabs.get(b).discarded, false);
  assert.equal(timers.t, null, 'nothing left to schedule');
  settings.set('memory.unload', false);
  await Promise.resolve();
  host.tabs.activate(a);
  await Promise.resolve();
  assert.equal(timers.t, null, 'disabled scheduler sets no timer');
  sched.dispose();
});

test('a tab still loading is unloaded only once its page has loaded', async () => {
  let now = 0;
  const timers = { t: null, setTimeout(fn, ms) { this.t = { fn, at: now + ms }; return 1; }, clearTimeout() { this.t = null; } };
  const host = createMockHost({ now: () => now, platform: 'linux' });
  const model = new TabModel(host.tabs);
  const settings = new Settings(host.prefs, SCHEMA);
  settings.set('memory.maxLoaded', 1);
  // As when Firefox starts with several pages: one selected, the others loading behind it.
  const a = host.tabs.open({ url: 'a' });
  const b = host.tabs.open({ url: 'b', background: true });
  const c = host.tabs.open({ url: 'c', background: true });
  host.tabs.patch(b, { loading: true });
  host.tabs.patch(c, { loading: true });
  const sched = new UnloadScheduler({ model, settings, now: () => now, timers });
  assert.deepEqual(await sched.run(), [], 'nothing is unloaded while it loads');
  host.tabs.patch(b, { loading: false });
  await Promise.resolve();
  assert.equal(host.tabs.get(b).discarded, true, 'unloaded once loaded');
  assert.equal(host.tabs.get(c).discarded, false);
  host.tabs.patch(c, { loading: false });
  await Promise.resolve();
  assert.equal(host.tabs.get(c).discarded, true);
  assert.equal(host.tabs.get(a).discarded, false);
  sched.dispose();
});

// Saving a tab takes the browser a moment. Passes in the meantime count it as gone.
test('a tab on its way out is not picked twice, nor another in its place', async () => {
  const host = createMockHost({ now: () => 0, platform: 'linux' });
  const model = new TabModel(host.tabs);
  const settings = new Settings(host.prefs, SCHEMA);
  const [a, b, c] = ['a', 'b', 'c'].map(url => host.tabs.open({ url }));
  settings.set('memory.maxLoaded', 2);
  const asked = [], saved = Promise.withResolvers(), discard = host.tabs.discard.bind(host.tabs);
  host.tabs.discard = async id => { asked.push(id); await saved.promise; return discard(id); };
  const sched = new UnloadScheduler({ model, settings, now: () => 0 });
  await Promise.all([sched.run(), sched.run(), Promise.resolve().then(() => saved.resolve())]);
  assert.deepEqual(asked, [a]);
  await new Promise(done => setImmediate(done));
  assert.deepEqual([a, b, c].map(id => model.get(id).discarded), [true, false, false]);
  sched.dispose();
});

test('another tab goes in the place of one that has something unsaved', async () => {
  const host = createMockHost({ now: () => 0, platform: 'linux' });
  const model = new TabModel(host.tabs);
  const settings = new Settings(host.prefs, SCHEMA);
  const [draft, b, c] = ['draft', 'b', 'c'].map(url => host.tabs.open({ url }));
  settings.set('memory.maxLoaded', 2);
  const discard = host.tabs.discard.bind(host.tabs), asked = [];
  host.tabs.discard = async (id, { careful }) => { asked.push([id, careful]); return id === draft ? false : discard(id); };
  const sched = new UnloadScheduler({ model, settings, now: () => 0 });
  await new Promise(done => setImmediate(done));
  assert.deepEqual(asked, [[draft, true], [b, true]], 'each is asked once');
  assert.deepEqual([draft, b, c].map(id => model.get(id).discarded), [false, true, false]);
  sched.dispose();
});

test('a tab the browser refuses to unload does not keep the timer busy', async () => {
  let now = 0;
  const timers = { t: null, setTimeout(fn, ms) { this.t = { fn, at: now + ms }; return 1; }, clearTimeout() { this.t = null; } };
  const host = createMockHost({ now: () => now, platform: 'linux' });
  const model = new TabModel(host.tabs);
  const settings = new Settings(host.prefs, SCHEMA);
  const stubborn = host.tabs.open({ url: 'about:config' });
  const other = host.tabs.open({ url: 'b' });
  const discard = host.tabs.discard.bind(host.tabs);
  host.tabs.discard = id => (id === stubborn ? false : discard(id));
  const sched = new UnloadScheduler({ model, settings, now: () => now, timers });
  now = 30 * MIN;
  assert.deepEqual(await sched.run(), [], 'refused tab is not reported as unloaded');
  assert.equal(timers.t, null, 'no retry loop for the refused tab');
  // Once the tab is used again it becomes a candidate again.
  host.tabs.activate(stubborn);
  host.tabs.activate(other);
  sched.run();
  assert.ok(timers.t, 'the tab is watched again after being used');
  sched.dispose();
});
