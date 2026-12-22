import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BookmarkTree } from '../src/core/bookmarks.mjs';
import { MockBookmarks, MockTabs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

function setup() {
  const tabs = new MockTabs();
  const host = new MockBookmarks({ tabs });
  host.seed([
    { title: 'Reading', children: [
      { title: 'MDN', url: 'https://developer.mozilla.org/' },
      { title: 'Specs', children: [{ title: 'HTML', url: 'https://html.spec.whatwg.org/' }] },
    ] },
    { separator: true },
    { title: 'Example', url: 'https://example.org/' },
  ]);
  return { tabs, host };
}

// Counts the host's children() calls, to see what the tree fetches.
function counting(host) {
  const calls = [];
  const children = host.children.bind(host);
  host.children = id => { calls.push(id); return children(id); };
  return calls;
}

const titles = tree => tree.rows().map(r => `${'  '.repeat(r.level - 1)}${r.node.type === 'separator' ? '---' : r.node.title}`);

test('the tree shows the root folder, one level, in order', async () => {
  const { host } = setup();
  const tree = new BookmarkTree(host);
  await tree.ready();
  assert.deepEqual(titles(tree), ['Reading', '---', 'Example']);
  const [reading, sep, example] = tree.rows();
  assert.equal(reading.expanded, false);
  assert.deepEqual([reading.pos, reading.size, example.pos, example.size], [1, 2, 2, 2], 'separators are not counted');
  assert.equal(sep.node.type, 'separator');
});

test('folders load when opened and are let go when closed', async () => {
  const { host } = setup();
  const calls = counting(host);
  const tree = new BookmarkTree(host);
  await tree.ready();
  assert.deepEqual(calls, ['toolbar', 'menu', 'other'], 'the other roots are checked for anything in them');
  const reading = tree.rows()[0].node.id;
  await tree.expand(reading);
  assert.deepEqual(titles(tree), ['Reading', '  MDN', '  Specs', '---', 'Example']);
  const specs = tree.rows()[2].node.id;
  await tree.expand(specs);
  assert.deepEqual(titles(tree), ['Reading', '  MDN', '  Specs', '    HTML', '---', 'Example']);
  tree.collapse(reading);
  assert.deepEqual(titles(tree), ['Reading', '---', 'Example']);
  assert.equal(tree.children(reading), null, 'children are dropped');
  assert.equal(tree.isExpanded(specs), false, 'folders below close too');
  assert.equal(calls.length, 5);
});

test('a host change refetches only loaded folders, once per batch', async () => {
  const { host } = setup();
  const tree = new BookmarkTree(host);
  await tree.ready();
  const calls = counting(host);
  let changes = 0;
  tree.on('change', () => changes++);
  host.add({ parentId: host.roots.toolbar, title: 'A', url: 'https://a.test/' });
  host.add({ parentId: host.roots.toolbar, title: 'B', url: 'https://b.test/' });
  await tree.ready();
  assert.deepEqual(calls, ['toolbar', 'menu', 'other'], 'one fetch for two changes');
  assert.equal(changes, 1);
  assert.deepEqual(titles(tree).slice(-2), ['A', 'B']);
  calls.length = 0;
  host.add({ parentId: host.roots.menu, title: 'Elsewhere', url: 'https://c.test/' });
  await tree.ready();
  assert.deepEqual(titles(tree).slice(-1), ['Bookmarks menu'], 'a root that gets its first bookmark shows up');
  assert.equal(tree.rows().at(-1).node.root, true);
});

test('a removed open folder closes', async () => {
  const { host } = setup();
  const tree = new BookmarkTree(host);
  await tree.ready();
  const reading = tree.rows()[0].node.id;
  await tree.expand(reading);
  host.remove(reading);
  await tree.ready();
  assert.equal(tree.isExpanded(reading), false);
  assert.deepEqual(titles(tree), ['---', 'Example']);
});

test('another root folder replaces everything loaded', async () => {
  const { host } = setup();
  host.add({ parentId: host.roots.other, title: 'Unsorted', url: 'https://u.test/' });
  const tree = new BookmarkTree(host);
  await tree.ready();
  await tree.expand(tree.rows()[0].node.id);
  await tree.setRoot('other');
  assert.deepEqual(titles(tree), ['Unsorted']);
  await tree.setRoot('nonsense');
  assert.deepEqual(titles(tree), ['Reading', '---', 'Example', 'Other bookmarks'], 'an unknown root falls back to the toolbar, other bookmarks after it');
  await tree.expand(tree.rows()[3].node.id);
  assert.deepEqual(titles(tree).slice(-2), ['Other bookmarks', '  Unsorted'], 'and opens like any folder');
});

test('a slow fetch for a folder closed meanwhile is ignored', async () => {
  const { host } = setup();
  const tree = new BookmarkTree(host);
  await tree.ready();
  const reading = tree.rows()[0].node.id;
  const pending = tree.expand(reading);
  assert.equal(tree.rows()[0].loading, true);
  tree.collapse(reading);
  await pending;
  assert.equal(tree.children(reading), null);
  assert.deepEqual(titles(tree), ['Reading', '---', 'Example']);
});

test('a failing host shows an empty folder instead of throwing', async () => {
  const { host } = setup();
  host.children = () => Promise.reject(new Error('places is closing'));
  const tree = new BookmarkTree(host);
  await tree.ready();
  assert.deepEqual(tree.rows(), []);
});

test('dispose stops listening to the host', async () => {
  const { host } = setup();
  const tree = new BookmarkTree(host);
  await tree.ready();
  let changes = 0;
  tree.on('change', () => changes++);
  tree.dispose();
  host.add({ parentId: host.roots.toolbar, title: 'Late', url: 'https://late.test/' });
  await tree.ready();
  assert.equal(changes, 0);
});

test('mock bookmarks insert at an index and open as tabs, pinned when asked', async () => {
  const { host, tabs } = setup();
  const id = await host.insert({ parentId: host.roots.toolbar, url: 'https://new.test/', title: 'New', index: 0 });
  const [first] = await host.children(host.roots.toolbar);
  assert.equal(first.id, id);
  assert.equal(first.index, 0);
  const tabId = await host.open(id, { pinned: true });
  const tab = tabs.list().find(t => t.id === tabId);
  assert.equal(tab.url, 'https://new.test/');
  assert.equal(tab.pinned, true);
  const folder = (await host.children(host.roots.toolbar)).find(n => n.type === 'folder');
  assert.equal(await host.open(folder.id), null, 'a folder does not open');
});

test('the bookmark button opens the toolbar folder', () => {
  assert.equal(SCHEMA['sidebar.bookmarksFolder'].default, 'toolbar');
  assert.deepEqual(SCHEMA['sidebar.bookmarksFolder'].values, ['toolbar', 'menu', 'other']);
});

test('a folder that keeps changing is read one at a time, and once more at the end', async () => {
  const { host } = setup();
  const tree = new BookmarkTree(host, { root: 'menu' });
  await tree.ready();
  const waiting = [], children = host.children.bind(host);
  let reads = 0;
  host.children = id => { reads++; return new Promise(done => waiting.push(() => done(children(id)))); };
  const settle = () => new Promise(done => setTimeout(done, 0));
  for (let i = 0; i < 50; i++) { host.add({ parentId: host.roots.menu, title: `Page ${i}`, url: `https://p${i}.test/` }); await settle(); }
  assert.equal(reads, 1, 'the first read is not done yet');
  waiting.shift()();
  await settle();
  assert.equal(reads, 2);
  waiting.shift()();
  await tree.ready();
  assert.equal(reads, 2);
  assert.equal(tree.children(tree.rootId).length, 50);
});
