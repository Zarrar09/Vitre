import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processTree, descendants, vitreRan, median } from '../scripts/bench-memory.mjs';

const proc = (pid, ppid, start) => ({ pid, ppid, bytes: 1, start: start == null ? null : BigInt(start) });
const ids = list => list.map(p => p.pid).sort((a, b) => a - b);

test('the tree holds the launcher, the browser and its content processes', () => {
  const all = [proc(1, 0, 1), proc(10, 1, 100), proc(11, 10, 110), proc(12, 10, 120), proc(13, 11, 130), proc(20, 1, 50), proc(99, 7, 5)];
  assert.deepEqual(ids(processTree(all, 10)), [10, 11, 12, 13]);
  assert.deepEqual(processTree(all, 42), []);
});

test('a process whose parent id was reused is not counted as a child', () => {
  // 30 was created by an earlier process with id 10 that exited before Firefox got that id.
  const all = [proc(10, 1, 100), proc(11, 10, 110), proc(30, 10, 40)];
  assert.deepEqual(ids(processTree(all, 10)), [10, 11]);
});

test('without start times the parent id is trusted', () => {
  const all = [proc(10, 1), proc(11, 10), proc(30, 10)];
  assert.deepEqual(ids(processTree(all, 10)), [10, 11, 30]);
});

test('children of a closed process are found until it was closed, not after', () => {
  const closed = { ...proc(10, 1, 100), end: 200n };
  // 10 was closed; its id went to an unrelated process 10 that started 31.
  const all = [proc(11, 10, 150), proc(10, 5, 300), proc(31, 10, 310)];
  assert.deepEqual(ids(descendants(all, [closed])), [11]);
});

test('Vitre is seen as started only from its own settings pref', () => {
  assert.ok(vitreRan('user_pref("browser.tabs.warnOnClose", false);\nuser_pref("vitre.schemaVersion", "1");\n'));
  assert.ok(!vitreRan('user_pref("dom.ipc.processCount", 4);\n'));
  assert.ok(!vitreRan('// user_pref("vitre.schemaVersion", "1");\n'));
});

test('median picks the middle sample', () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([2]), 2);
});
