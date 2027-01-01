import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  processTree, descendants, vitreRan, median, parsePrefs, prefLine, parseVariant, benchOptions,
  localLayout, localHosts, localPage, FRESH_HOSTS, processKind, groupByKind, notInEffect, report, listsReady, listPrefs,
} from '../scripts/bench-memory.mjs';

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

test('the tracking protection lists are seen as downloaded from the pref Firefox writes', () => {
  assert.ok(listsReady('user_pref("a", 1);\nuser_pref("browser.safebrowsing.provider.mozilla.nextupdatetime", "1765000000000");\n'));
  assert.ok(!listsReady('user_pref("browser.safebrowsing.provider.google4.nextupdatetime", "1");\n'));
});

test('a new profile gets the update times of the downloaded lists and nothing else', () => {
  const prefs = [
    'user_pref("browser.safebrowsing.provider.mozilla.lastupdatetime", "1765000000000");',
    'user_pref("browser.safebrowsing.provider.google4.nextupdatetime", "1765000900000");',
    'user_pref("browser.safebrowsing.provider.mozilla.pver", "2.2");',
    'user_pref("app.normandy.user_id", "x");',
  ].join('\r\n');
  assert.deepEqual(listPrefs(prefs), [
    'user_pref("browser.safebrowsing.provider.mozilla.lastupdatetime", "1765000000000");',
    'user_pref("browser.safebrowsing.provider.google4.nextupdatetime", "1765000900000");',
  ]);
});

test('median picks the middle sample', () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([2]), 2);
});

test('prefs files are read as names and typed values', () => {
  const text = [
    '// comment with pref("not.a.pref", 1);',
    'pref("dom.ipc.processCount", 4);',
    'user_pref("browser.contentblocking.category", "strict");',
    '  pref("network.prefetch-next", false);',
    'pref("quoted", "a \\"b\\"");',
  ].join('\n');
  assert.deepEqual(parsePrefs(text), [
    { name: 'dom.ipc.processCount', value: 4 },
    { name: 'browser.contentblocking.category', value: 'strict' },
    { name: 'network.prefetch-next', value: false },
    { name: 'quoted', value: 'a "b"' },
  ]);
});

test('every line of the engine prefs file is read', () => {
  const text = readFileSync(new URL('../engine/prefs/vitre.js', import.meta.url), 'utf8');
  const lines = text.split('\n').filter(l => /^pref\(/.test(l));
  assert.equal(parsePrefs(text).length, lines.length);
});

test('a pref written for user.js reads back the same', () => {
  for (const p of [{ name: 'a.b', value: 1 }, { name: 'c', value: true }, { name: 'd', value: 'x "y"' }]) {
    assert.deepEqual(parsePrefs(prefLine(p)), [p]);
  }
});

test('a variant is a label and typed prefs', () => {
  assert.deepEqual(parseVariant('strict:browser.contentblocking.category=strict'), {
    label: 'strict', prefs: [{ name: 'browser.contentblocking.category', value: 'strict' }],
  });
  assert.deepEqual(parseVariant('two:a=true,b=-1,c="false"').prefs, [
    { name: 'a', value: true }, { name: 'b', value: -1 }, { name: 'c', value: 'false' },
  ]);
  assert.throws(() => parseVariant('nolabel'), /expected/);
  assert.throws(() => parseVariant('Upper:a=1'), /expected/);
  assert.throws(() => parseVariant('x:=1'), /not <pref>=<value>/);
  assert.throws(() => parseVariant('vitre:a=1'), /taken/);
});

test('options have defaults and refuse bad input', () => {
  const o = benchOptions(['--firefox', 'ff']);
  assert.deepEqual({ ...o, variants: o.variants.length }, { firefox: 'ff', waitS: 60, samples: 5, pages: 'live', tabs: 12, breakdown: false, speed: false, port: 2851, variants: 0, cold: false });
  assert.equal(benchOptions(['--firefox', 'ff', '--cold']).cold, true);
  assert.equal(benchOptions([], { VITRE_FIREFOX: 'env' }).firefox, 'env');
  assert.equal(benchOptions(['--firefox', 'ff', '--variant', 'a:x=1', '--variant', 'b:y=2']).variants.length, 2);
  assert.throws(() => benchOptions([]), /--firefox/);
  assert.throws(() => benchOptions(['--firefox', 'ff', '--pages', 'some']), /live or local/);
  assert.equal(benchOptions(['--firefox', 'ff', '--tabs', '4']).tabs, 4);
  for (const tabs of ['1', '13', 'few']) assert.throws(() => benchOptions(['--firefox', 'ff', '--tabs', tabs]), /--tabs/);
  assert.throws(() => benchOptions(['--firefox', 'ff', '--samples', '0']), /--samples/);
  assert.throws(() => benchOptions(['--firefox', 'ff', '--port', '80']), /--port/);
  assert.throws(() => benchOptions(['--firefox', 'ff', '--speed']), /--breakdown/);
  assert.throws(() => benchOptions(['--firefox', 'ff', '--variant', 'a:x=1', '--variant', 'a:y=2']), /twice/);
  assert.throws(() => benchOptions(['--firefox', 'ff', '--nope']), /nope/);
});

test('the local page set has 12 pages on 10 sites with shared and unique third parties', () => {
  const layout = localLayout();
  assert.equal(layout.length, 12);
  assert.equal(new Set(layout.map(p => p.host)).size, 10);
  const frames = layout.flatMap(p => p.frames);
  const uses = new Map();
  for (const h of frames) uses.set(h, (uses.get(h) ?? 0) + 1);
  assert.equal([...uses.values()].filter(n => n > 1).length, 4, 'four shared third parties');
  assert.equal([...uses.values()].filter(n => n === 1).length, 12, 'one third party of its own per page');
  // No third party is also a first party, and the fresh sites are used by no page.
  const hosts = localHosts(layout);
  assert.ok(layout.every(p => !frames.includes(p.host)));
  assert.ok(FRESH_HOSTS.every(h => !hosts.includes(h)));
  assert.ok(hosts.every(h => /^127\.0\.0\.\d+$/.test(h)));
});

test('a local page is the same every time and holds its frames', () => {
  const opts = { title: 'T', paragraphs: 3, objects: 5, canvas: [10, 20], frames: ['http://127.0.0.31:1/frame/1-0'] };
  assert.equal(localPage(opts), localPage(opts));
  assert.match(localPage(opts), /<iframe src="http:\/\/127\.0\.0\.31:1\/frame\/1-0"/);
  assert.doesNotMatch(localPage({ ...opts, frames: [] }), /<iframe/);
});

const info = {
  parent: 10,
  children: [
    { pid: 11, type: 'webIsolated', origin: 'https://a.example' },
    { pid: 12, type: 'webIsolated', origin: 'https://b.example' },
    { pid: 13, type: 'gpu' },
    { pid: 14, type: 'utility', actors: ['audioDecoder_WMF'] },
  ],
};
const tree = [
  { pid: 1, bytes: 5, name: 'firefox' }, { pid: 10, bytes: 100, name: 'firefox' }, { pid: 11, bytes: 30, name: 'firefox' },
  { pid: 12, bytes: 20, name: 'firefox' }, { pid: 13, bytes: 40, name: 'firefox' }, { pid: 14, bytes: 3, name: 'firefox' },
  { pid: 15, bytes: 2, name: 'crashhelper' },
];

test('each process of the tree gets its kind', () => {
  assert.deepEqual(tree.map(p => processKind(p, info, 1)),
    ['launcher', 'browser', 'webIsolated', 'webIsolated', 'gpu', 'utility (audioDecoder_WMF)', 'other (crashhelper)']);
});

test('processes are grouped by kind, largest first', () => {
  const groups = groupByKind(tree, info, 1);
  assert.deepEqual(Object.keys(groups), ['browser', 'webIsolated', 'gpu', 'launcher', 'utility (audioDecoder_WMF)', 'other (crashhelper)']);
  assert.deepEqual(groups.webIsolated, { count: 2, bytes: 50 });
});

test('prefs that did not take are found', () => {
  const expected = [{ name: 'a', value: 1 }, { name: 'b', value: false }, { name: 'c', value: 'x' }];
  const actual = [{ name: 'a', value: 1 }, { name: 'b', value: true, locked: true }];
  assert.deepEqual(notInEffect(expected, actual), [
    { name: 'b', want: false, got: true, locked: true },
    { name: 'c', want: 'x', got: null, locked: false },
  ]);
});

test('the report compares every run with stock and shows the breakdown when there is one', () => {
  const detail = (loaded, groups) => ({
    groups, sites: ['https://a.example'], tabs: [{ loaded: true, blocked: 3 }, { loaded, blocked: null }], prefs: [{ name: 'fission.autostart', value: true }],
    notInEffect: [], speed: { newSite: [100, 90, 95], newTab: 20, switchBack: { unloaded: !loaded, ms: 300 } },
  });
  const runs = [
    { label: 'stock', vitre: false, prefs: [], mb: 1000, min: 990, max: 1010, procs: 20, detail: detail(true, { browser: { count: 1, bytes: 500 * 1048576 } }) },
    { label: 'vitre', vitre: true, prefs: [], mb: 900, min: 890, max: 910, procs: 18, detail: detail(false, { browser: { count: 1, bytes: 510 * 1048576 }, gpu: { count: 1, bytes: 1048576 } }) },
    { label: 'strict', vitre: true, prefs: [{ name: 'x', value: 'y' }], mb: 800, min: 790, max: 810, procs: 15, detail: detail(false, {}) },
  ];
  const text = report(runs, { date: '2026-12-11', ver: '153.9.0', pages: 12, samples: 5, waitS: 60, pageSet: 'local', lists: true });
  assert.match(text, /\| Stock Firefox ESR 153\.9\.0 \| 1000 MB \| 990 to 1010 MB \| 20 \| {2}\|/);
  assert.match(text, /started with the same tracking protection and Safe Browsing lists/);
  assert.match(text, /\| Vitre \| 900 MB \| 890 to 910 MB \| 18 \| -100 MB \(-10\.0 percent\), -2 processes \|/);
  assert.match(text, /Vitre \+ strict adds `x` = "y"\./);
  assert.match(text, /\| browser \| 1, 500 MB \| 1, 510 MB \| 0 \|/);
  assert.match(text, /\| gpu \| 0 \| 1, 1 MB \| 0 \|/);
  assert.match(text, /Vitre: 1 of 2 tabs loaded, 1 isolated sites, 3 blocked origins over the loaded tabs, every pref of the run in effect\./);
  assert.match(text, /\| Vitre \| 100, 90, 95 \| 20 \| 300 \(was unloaded\) \|/);
});
