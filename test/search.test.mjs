import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Search, pageKey, readQuery } from '../src/core/search.mjs';
import { createMockHost } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';

function setup({ delay = 0 } = {}) {
  const host = createMockHost({ platform: 'win' });
  host.tabs.open({ url: 'https://developer.mozilla.org/en-US/', title: 'MDN Web Docs' });
  host.tabs.open({ url: 'https://example.org/', title: 'Example Domain', background: true });
  host.bookmarks.seed([
    { title: 'MDN home', url: 'https://developer.mozilla.org/en-US' },
    { title: 'Mozilla blog', url: 'https://blog.mozilla.org/' },
    { title: 'Run a script', url: 'javascript:alert(1)' },
  ]);
  for (const page of [
    { url: 'https://blog.mozilla.org/', title: 'Mozilla blog' },
    { url: 'https://www.mozilla.org/firefox/', title: 'Firefox from Mozilla' },
    { url: 'https://www.mozilla.org/firefox/', title: 'Firefox from Mozilla' },
    { url: 'data:text/html,mozilla', title: 'mozilla data page' },
  ]) host.history.visit(page);
  const model = new TabModel(host.tabs);
  return { host, model, search: new Search({ model, bookmarks: host.bookmarks, history: host.history, delay }) };
}

// Collects every call of onResults until the one that is no longer pending.
function run(search, text) {
  return new Promise(resolve => {
    const calls = [];
    search.query(text, r => { calls.push(r); if (!r.pending) resolve(calls); });
  });
}

const urls = list => list.map(i => i.url);

test('open tabs come back at once, the rest when the host answers', async () => {
  const { search } = setup();
  const calls = await run(search, 'mozilla');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].pending, true);
  assert.deepEqual(urls(calls[0].tabs), ['https://developer.mozilla.org/en-US/']);
  assert.deepEqual(calls[0].bookmarks, []);
  const done = calls[1];
  assert.deepEqual(urls(done.tabs), urls(calls[0].tabs));
  assert.deepEqual(urls(done.bookmarks), ['https://blog.mozilla.org/'], 'the open MDN tab hides its bookmark');
  assert.deepEqual(urls(done.history), ['https://www.mozilla.org/firefox/'], 'the blog shows once, as a bookmark');
});

test('pages that do not open as pages are left out', async () => {
  const { search } = setup();
  const [, done] = await run(search, 'mozilla');
  const all = [...done.bookmarks, ...done.history].map(i => i.url);
  assert.ok(!all.some(u => /^(javascript|data):/.test(u)), all.join(', '));
  const [, script] = await run(search, 'script');
  assert.deepEqual(script.bookmarks, []);
});

test('an empty query lists open tabs, most recently used first, and asks nothing', async () => {
  const { search, host, model } = setup();
  let asked = 0;
  const original = host.history.search.bind(host.history);
  host.history.search = (...a) => { asked++; return original(...a); };
  host.tabs.activate(model.list()[1].id);
  const calls = await run(search, '  ');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].pending, false);
  assert.deepEqual(urls(calls[0].tabs), ['https://example.org/', 'https://developer.mozilla.org/en-US/']);
  assert.equal(asked, 0);
});

test('matched title letters are marked for open tabs', async () => {
  const { search } = setup();
  const [first] = await run(search, 'web');
  assert.deepEqual(first.tabs[0].indices, [4, 5, 6]);
});

test('a newer query drops the answers to an older one', async () => {
  const { search } = setup({ delay: 5 });
  const old = [];
  search.query('blog', r => old.push(r));
  const calls = await run(search, 'firefox');
  await new Promise(r => setTimeout(r, 30));
  assert.equal(old.length, 1, 'only the immediate tab results of the old query arrived');
  assert.deepEqual(urls(calls.at(-1).history), ['https://www.mozilla.org/firefox/']);
});

test('cancel stops answers still on their way', async () => {
  const { search } = setup({ delay: 5 });
  const calls = [];
  search.query('mozilla', r => calls.push(r));
  search.cancel();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(calls.length, 1);
});

test('a failing host leaves its group empty', async () => {
  const { search, host } = setup();
  host.history.search = () => Promise.reject(new Error('database closed'));
  const [, done] = await run(search, 'mozilla');
  assert.deepEqual(done.history, []);
  assert.deepEqual(urls(done.bookmarks), ['https://blog.mozilla.org/']);
});

test('without bookmarks or history only tabs are searched', async () => {
  const { model } = setup();
  const search = new Search({ model });
  const calls = await run(search, 'example');
  assert.equal(calls.length, 1);
  assert.deepEqual(urls(calls[0].tabs), ['https://example.org/']);
});

test('a sign in front keeps to one group (issue #117)', async () => {
  assert.deepEqual(readQuery('* glass'), { scope: 'bookmarks', query: 'glass' });
  assert.deepEqual(readQuery('^glass '), { scope: 'history', query: 'glass' });
  assert.deepEqual(readQuery('5 * 4'), { scope: null, query: '5 * 4' }, 'only in front');

  const { search } = setup();
  const marks = (await run(search, '*mozilla')).at(-1);
  assert.deepEqual(urls(marks.bookmarks), ['https://developer.mozilla.org/en-US', 'https://blog.mozilla.org/'], 'also the page that is open');
  assert.deepEqual([marks.tabs, marks.history], [[], []]);

  const tabs = await run(search, '% mozilla');
  assert.equal(tabs.length, 1, 'open tabs need no answer from the host');
  assert.deepEqual(urls(tabs[0].tabs), ['https://developer.mozilla.org/en-US/']);

  const visits = (await run(search, '^mozilla')).at(-1);
  assert.deepEqual(urls(visits.history).sort(), ['https://blog.mozilla.org/', 'https://www.mozilla.org/firefox/']);
  assert.deepEqual([visits.tabs, visits.bookmarks], [[], []]);
});

test('pages compare without fragment and trailing slash', () => {
  assert.equal(pageKey('https://a.test/x/#top'), pageKey('https://a.test/x'));
  assert.notEqual(pageKey('https://a.test/x?y=1'), pageKey('https://a.test/x'));
});

test('mock history finds every word and puts the most visited first', async () => {
  const { host } = setup();
  host.history.visit({ url: 'https://firefox.test/', title: 'Firefox test' });
  const found = await host.history.search('firefox', 5);
  assert.deepEqual(urls(found), ['https://www.mozilla.org/firefox/', 'https://firefox.test/']);
  assert.deepEqual(await host.history.search('firefox nothing', 5), []);
});
