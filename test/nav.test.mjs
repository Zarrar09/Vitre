import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FirefoxNav } from '../src/hosts/firefox/nav.mjs';

// A window with one tab, whose pages are named by number. unused: those left again without a click.
function setup({ count, index, unused = [], where = 'current' }) {
  const did = [];
  const win = {
    document: { getElementById: () => null },
    BrowserUtils: { navigationRequireUserInteraction: true, whereToOpenLink: () => where },
    duplicateTabIn: (tab, to, step) => did.push([tab, to, step]),
    gBrowser: {
      selectedTab: 'tab',
      gotoIndex: at => did.push(at),
      selectedBrowser: { browsingContext: { sessionHistory: {
        count, index,
        getEntryAtIndex: i => ({ title: `Page ${i}`, URI: { spec: `https://a.example/${i}` }, hasUserInteraction: !unused.includes(i) }),
      } } },
    },
  };
  const nav = new FirefoxNav(win);
  return { nav, did, steps: () => nav.pages().map(p => p.step) };
}

test('the pages of a tab come newest first, counted from the one it is on', () => {
  const { nav, steps } = setup({ count: 4, index: 2 });
  assert.deepEqual(steps(), [1, 0, -1, -2]);
  assert.deepEqual(nav.pages()[2], { step: -1, title: 'Page 1', url: 'https://a.example/1', icon: 'page-icon:https://a.example/1#size=64' });
});

test('of a long way only the part around the page is listed, and always as much as fits', () => {
  assert.deepEqual(setup({ count: 40, index: 20 }).steps(), [7, 6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7]);
  assert.deepEqual([setup({ count: 40, index: 39 }).steps(), setup({ count: 40, index: 0 }).steps()].map(s => [s[0], s.at(-1), s.length]), [[0, -14, 15], [14, 0, 15]]);
  assert.deepEqual(setup({ count: 0, index: -1 }).steps(), []);
});

test('pages that moved on by themselves are left out, but never the one shown or the newest', () => {
  assert.deepEqual(setup({ count: 5, index: 2, unused: [1, 2, 3, 4] }).steps(), [2, 0, -2]);
});

test('a page of the list opens here, or in a new tab with Ctrl or the middle button', () => {
  const here = setup({ count: 5, index: 3 });
  here.nav.go(-2);
  assert.deepEqual(here.did, [1]);
  const beside = setup({ count: 5, index: 3, where: 'tab' });
  beside.nav.go(-2, {});
  assert.deepEqual(beside.did, [['tab', 'tab', -2]]);
});
