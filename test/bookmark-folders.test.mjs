import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BookmarkFolders, dropSpot } from '../src/core/bookmark-folders.mjs';
import { MockBookmarks, MockTabs } from '../src/core/host.mjs';
import { FirefoxBookmarks } from '../src/hosts/firefox/bookmarks.mjs';

const site = (title, url = `https://${title.toLowerCase()}.test/`) => ({ title, url });

async function setup() {
  const host = new MockBookmarks();
  host.seed([
    site('One'),
    { title: 'Reading', children: [site('A'), { title: 'Deep', children: [site('X')] }, site('B'), site('C'), site('D')] },
    site('Two'), site('Three'),
  ]);
  const folders = new BookmarkFolders(host);
  await folders.ready();
  const names = () => folders.items.map(n => n.title);
  const id = title => [...folders.items, ...folders.openItems].find(n => n.title === title).id;
  return { host, folders, names, id };
}

test('a folder is shown in order, with the first four bookmarks of each folder on its pile', async () => {
  const { folders, names, id } = await setup();
  assert.equal(folders.loaded, true);
  assert.deepEqual(names(), ['One', 'Reading', 'Two', 'Three']);
  assert.deepEqual(folders.pile(id('Reading')).map(n => n.title), ['A', 'B', 'C', 'D'], 'folders inside are skipped');
  assert.equal(folders.pile(id('One')), null);
  folders.dispose();
});

test('a pile follows what is in its folder', async () => {
  const { host, folders, id } = await setup();
  await host.insert({ parentId: id('Reading'), url: 'https://new.test/', title: 'New', index: 0 });
  await folders.ready();
  assert.deepEqual(folders.pile(id('Reading')).map(n => n.title), ['New', 'A', 'B', 'C']);
  folders.dispose();
});

test('one folder is open at a time, with the way back from the folders inside it', async () => {
  const { folders, id } = await setup();
  await folders.enter(id('Reading'));
  assert.deepEqual(folders.openItems.map(n => n.title), ['A', 'Deep', 'B', 'C', 'D']);
  assert.equal(folders.pile(id('Reading')).length, 4, 'its own pile stays');
  await folders.enter(id('Deep'));
  assert.equal(folders.depth, 2);
  assert.equal(folders.parent, folders.items.find(n => n.title === 'Reading').id);
  assert.deepEqual(folders.openItems.map(n => n.title), ['X']);
  folders.back();
  assert.deepEqual(folders.openItems.map(n => n.title), ['A', 'Deep', 'B', 'C', 'D']);
  folders.close();
  assert.equal(folders.open, null);
  assert.deepEqual(folders.openItems, []);
  assert.deepEqual([folders.folder, folders.parent], [folders.rootId, null]);
  assert.deepEqual(folders.shown, folders.items, 'back at the root');
  folders.dispose();
});

test('an open folder that is removed closes', async () => {
  const { host, folders, id } = await setup();
  await folders.enter(id('Reading'));
  await host.remove(folders.open);
  await folders.ready();
  assert.equal(folders.open, null);
  folders.dispose();
});

test('moving counts the other items only', async () => {
  const { folders, names, id } = await setup();
  await folders.move(id('One'), id('Three'));
  await folders.ready();
  assert.deepEqual(names(), ['Reading', 'Two', 'One', 'Three'], 'forwards');
  await folders.move(id('Three'), id('Reading'));
  await folders.ready();
  assert.deepEqual(names(), ['Three', 'Reading', 'Two', 'One'], 'backwards');
  await folders.move(id('Three'), null);
  await folders.ready();
  assert.deepEqual(names(), ['Reading', 'Two', 'One', 'Three'], 'to the end');
  folders.dispose();
});

test('moving inside an open folder leaves the one around it alone', async () => {
  const { folders, names, id } = await setup();
  await folders.enter(id('Reading'));
  await folders.move(id('D'), id('A'));
  await folders.ready();
  assert.deepEqual(folders.openItems.map(n => n.title), ['D', 'A', 'Deep', 'B', 'C']);
  await folders.move(id('D'), null);
  await folders.ready();
  assert.deepEqual(folders.openItems.map(n => n.title), ['A', 'Deep', 'B', 'C', 'D']);
  assert.deepEqual(names(), ['One', 'Reading', 'Two', 'Three']);
  folders.dispose();
});

test('a place among the icons is on one, or in the gap beside it', () => {
  // Two rows of three, 40 wide with 10 between.
  const boxes = [0, 1, 2, 3, 4, 5].map(i => {
    const left = (i % 3) * 50, top = Math.floor(i / 3) * 50;
    return { left, top, right: left + 40, bottom: top + 40 };
  });
  assert.deepEqual(dropSpot(boxes, 20, 20), { at: 0, on: true }, 'the middle of the first');
  assert.deepEqual(dropSpot(boxes, 4, 20), { at: 0, on: false }, 'its left edge');
  assert.deepEqual(dropSpot(boxes, 38, 20), { at: 1, on: false }, 'its right edge is the gap after it');
  assert.deepEqual(dropSpot(boxes, 45, 20), { at: 1, on: false }, 'between two');
  assert.deepEqual(dropSpot(boxes, 148, 20), { at: 3, on: false }, 'past the end of a row is before the next row');
  assert.deepEqual(dropSpot(boxes, 70, 70), { at: 4, on: true }, 'the second row');
  assert.deepEqual(dropSpot(boxes, 148, 70), { at: 6, on: false }, 'past the last');
  assert.deepEqual(dropSpot([], 5, 5), { at: 0, on: false }, 'nothing there yet');
});

test('a bookmark can open in a tab that is already there', async () => {
  const tabs = new MockTabs();
  const host = new MockBookmarks({ tabs });
  host.seed([site('One')]);
  const [one] = await host.children(host.roots.toolbar);
  const home = tabs.open({ url: 'about:home' });
  assert.equal(await host.open(one.id, { tab: home }), home);
  assert.deepEqual(tabs.list().map(t => t.url), ['https://one.test/']);
});

test('the bookmarks menu comes last, and nothing lands behind it', async () => {
  const { host, folders, names, id } = await setup();
  host.seed([site('Imported')], host.roots.menu);
  await folders.ready();
  assert.equal(names().at(-1), 'Bookmarks menu');
  assert.equal(folders.indexBefore(null), 4);
  assert.equal(folders.indexBefore(host.roots.menu, id('One')), 3);
  folders.dispose();
});

test('a bookmark dropped on another makes a folder of both in its place', async () => {
  const { host, folders, names, id } = await setup();
  const folder = await folders.group(id('One'), id('Two'));
  await folders.ready();
  assert.deepEqual(names(), ['Reading', 'New folder', 'Three']);
  assert.deepEqual((await host.children(folder)).map(n => n.title), ['Two', 'One']);
  folders.dispose();
});

test('removing a folder can be undone, contents and place included', async () => {
  const { host, folders, names, id } = await setup();
  const folder = id('Reading');
  const undo = await host.remove(folder);
  await folders.ready();
  assert.deepEqual(names(), ['One', 'Two', 'Three']);
  await undo();
  await folders.ready();
  assert.deepEqual(names(), ['One', 'Reading', 'Two', 'Three']);
  assert.equal((await host.children(folder)).length, 5);
  folders.dispose();
});

// Firefox's side: what the host asks of Places.
function places() {
  const items = [
    { guid: 'a', parentGuid: 't', index: 0, type: 1, title: 'Known', url: 'https://known.test/' },
    { guid: 'b', parentGuid: 't', index: 1, type: 1, title: 'Unknown', url: 'https://unknown.test/' },
  ];
  let listener;
  const asked = [];
  const P = {
    bookmarks: {
      TYPE_BOOKMARK: 1, TYPE_FOLDER: 2, TYPE_SEPARATOR: 3, toolbarGuid: 't', menuGuid: 'm', unfiledGuid: 'u',
      async fetch(q, each) {
        if (q.index !== undefined) return items.find(i => i.parentGuid === q.parentGuid && i.index === q.index) ?? null;
        items.filter(i => i.parentGuid === q.parentGuid).forEach(i => each?.(i));
        return null;
      },
      search: async () => items,
    },
    observers: { addListener: (_, fn) => { listener = fn; }, removeListener() {} },
    toURI: url => url,
    favicons: { getFaviconForPage: async url => { asked.push(url); return url.includes('unknown') ? null : {}; } },
  };
  return { P, asked, fire: events => listener(events) };
}

test('a page Firefox has no icon for is left without one, until its icon arrives', async () => {
  const { P, asked, fire } = places();
  const host = new FirefoxBookmarks(P, null);
  const changes = [];
  host.on('change', d => changes.push(d));
  assert.deepEqual((await host.children('t')).map(n => n.icon), ['page-icon:https://known.test/#size=64', '']);
  assert.deepEqual((await host.preview('t', 1)).map(n => n.title), ['Known']);
  assert.deepEqual((await host.search('known')).map(n => !!n.icon), [true, false], 'nor does a search show the globe');
  fire([{ type: 'favicon-changed', url: 'https://elsewhere.test/' }]);
  assert.equal(changes.length, 0, 'other pages are none of its business');
  fire([{ type: 'favicon-changed', url: 'https://unknown.test/' }]);
  assert.deepEqual(changes, [{ folders: ['t'], removed: [], added: [] }]);
  assert.equal(asked.length, 2, 'each address is asked about once');
});

test('undo only takes back the removal it came from', async () => {
  const { P } = places();
  const done = [];
  const history = {
    topUndoEntry: null,
    Remove({ guids }) { const t = { transact: async () => { done.push(`remove ${guids}`); history.topUndoEntry = [t]; } }; return t; },
    async undo() { done.push('undo'); },
  };
  const host = new FirefoxBookmarks(P, null, () => history);
  const undo = await host.remove('a');
  const other = await host.remove('b');
  await undo();
  assert.deepEqual(done, ['remove a', 'remove b'], 'something else was done since');
  await other();
  assert.equal(done.at(-1), 'undo');

  P.bookmarks.fetch = async ({ url }, each) => { if (url === 'https://known.test/') ['c', 'd'].forEach(guid => each({ guid })); };
  const page = await host.removePage('https://known.test/');
  assert.equal(done.at(-1), 'remove c,d', 'every bookmark of a page at once');
  await page();
  assert.equal(done.at(-1), 'undo');
  assert.equal(await host.removePage('https://other.test/'), null, 'nothing to remove');
});
