import test from 'node:test';
import assert from 'node:assert/strict';
import { byDay, dayLabel, dayStart, nextDay } from '../src/core/days.mjs';
import { HistoryList, ClosedTabList, DownloadList, matchesDownload } from '../src/core/library.mjs';
import { MockClosedTabs, MockHistory } from '../src/core/host.mjs';

const NOW = new Date(2026, 5, 17, 15, 0).getTime();   // a Wednesday
const HOUR = 60 * 60 * 1000;
const at = (day, hour) => new Date(2026, 5, day, hour).getTime();
const shape = list => list.days.map(d => [d.label, d.items.map(i => i.title || i.name)]);

test('days are named as people name them', () => {
  assert.equal(dayLabel(dayStart(NOW), NOW), 'Today');
  assert.equal(dayLabel(dayStart(at(16, 23)), NOW), 'Yesterday');
  assert.equal(dayLabel(dayStart(at(12, 9)), NOW), new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(at(12, 9)));
  assert.match(dayLabel(dayStart(at(2, 9)), NOW), /2/);
  assert.match(dayLabel(new Date(2024, 0, 5).getTime(), NOW), /2024/, 'another year says so');
  assert.equal(nextDay(dayStart(at(16, 5))), dayStart(at(17, 0)));
});

test('a list goes by day, newest first, and what has no time yet is today', () => {
  const days = byDay([{ time: 0 }, { time: at(17, 9) }, { time: at(16, 9) }], NOW);
  assert.deepEqual(days.map(d => [d.label, d.items.length]), [['Today', 2], ['Yesterday', 1]]);
});

function historyOf(visits) {
  const history = new MockHistory({ now: () => NOW });
  for (const [title, time, url = `https://${title}.example/`] of visits) history.visit({ url, title, time });
  return { history, list: new HistoryList({ history, now: () => NOW }) };
}

test('history: a page has one row a day, at its last visit', async () => {
  const { list } = historyOf([['a', at(17, 9)], ['b', at(17, 10)], ['a', at(17, 11)], ['a', at(16, 9)]]);
  await list.search();
  assert.deepEqual(shape(list), [['Today', ['a', 'b']], ['Yesterday', ['a']]]);
  assert.equal(list.days[0].items[0].time, at(17, 11));
  assert.equal(list.ended, true);
});

test('history: is read a part at a time, past parts that hold nothing new', async () => {
  const visits = [];
  for (let i = 0; i < 150; i++) visits.push(['same', at(17, 14) - i * 1000]);
  for (let i = 0; i < 70; i++) visits.push([`p${i}`, at(16, 9) - i * 1000]);
  const { history, list } = historyOf(visits);
  const asked = [];
  const visitsOf = history.visits.bind(history);
  history.visits = options => { asked.push(options.before); return visitsOf(options); };
  await list.search();
  assert.deepEqual(shape(list), [['Today', ['same']]]);
  assert.equal(asked.length, 1, 'nothing more is read before it is asked for');
  await list.more();
  assert.equal(list.days.length, 2, 'the parts with only the same page are read past');
  await Promise.all([list.more(), list.more()]);
  while (!list.ended) await list.more();
  assert.equal(list.days[1].items.length, 70);
  assert.equal(new Set(list.days.flatMap(d => d.items.map(i => i.id))).size, 71);
});

test('history: a slow search never follows a newer one', async () => {
  const { history, list } = historyOf([['apple', at(17, 9)], ['banana', at(17, 10)]]);
  await list.search();
  const waiting = [];
  const visitsOf = history.visits.bind(history);
  history.visits = options => new Promise(done => waiting.push(() => done(visitsOf(options))));
  const tick = () => new Promise(r => setTimeout(r, 0));
  const first = list.search('apple'); await tick();
  const second = list.search('banana'); await tick();
  assert.deepEqual(shape(list), [['Today', ['banana', 'apple']]], 'what was there stays meanwhile');
  waiting[1](); await second;
  waiting[0](); await first;
  assert.deepEqual(shape(list), [['Today', ['banana']]]);
});

test('history: a page, a site, a day and a time can be removed', async () => {
  const { history, list } = historyOf([
    ['one', at(17, 14), 'https://site.example/1'], ['two', at(17, 13), 'https://site.example/2'], ['other', at(17, 9)],
    ['one', at(16, 9), 'https://site.example/1'], ['old', at(15, 9)], ['older', at(14, 9)],
  ]);
  await list.search();
  const gone = list.remove(list.days[0].items[0]);
  assert.deepEqual(shape(list).slice(0, 2), [['Today', ['two', 'other']], [list.days[1].label, ['old']]], 'at once, on every day');
  await gone;
  await list.removeSite({ url: 'https://site.example/9' });
  assert.deepEqual(shape(list)[0], ['Today', ['other']]);
  await list.removeDay(list.days[1]);
  assert.deepEqual(list.days.flatMap(d => d.items.map(i => i.title)), ['other', 'older']);
  await list.removeSince(NOW - 8 * HOUR);
  await list.search();
  assert.deepEqual(list.days.flatMap(d => d.items.map(i => i.title)), ['older'], 'gone from the history too');
  assert.deepEqual(await history.search('site'), []);
});

test('history: clearing it all reads nothing back while it is on its way out', async () => {
  const { history, list } = historyOf(Array.from({ length: 150 }, (_, i) => [`p${i}`, at(17, 14) - i * HOUR]));
  await list.search();
  const { removeBetween } = history;
  let release;
  history.removeBetween = async (...args) => { await new Promise(r => { release = r; }); return removeBetween.apply(history, args); };
  const done = list.removeSince(0);
  assert.equal(list.days.length, 0, 'gone at once');
  const more = list.more();   // the end of the list is in view
  await new Promise(r => setTimeout(r, 0));
  assert.equal(list.days.length, 0);
  release();
  await Promise.all([done, more]);
  assert.deepEqual([list.days.length, list.ended], [0, true]);
});

test('history: after the last hour is cleared, a page shows where it was before that', async () => {
  const { list } = historyOf([['a', NOW - HOUR / 2], ['a', NOW - 3 * HOUR], ['b', NOW - HOUR / 4]]);
  await list.search();
  await list.removeSince(NOW - HOUR);
  assert.deepEqual(list.days.flatMap(d => d.items.map(i => [i.title, i.time])), [['a', NOW - 3 * HOUR]]);
});

test('history: what could not be removed comes back', async () => {
  const { history, list } = historyOf([['a', at(17, 9)]]);
  await list.search();
  history.remove = () => Promise.reject(new Error('busy'));
  await list.remove(list.days[0].items[0]);
  assert.deepEqual(shape(list), [['Today', ['a']]]);
});

function fakeDownloads(files) {
  let changed = null;
  return {
    files, asked: [],
    on(type, fn) { changed = fn; return () => { changed = null; }; },
    get followed() { return !!changed; },
    change() { changed?.(); },
    async recent(limit, options) {
      this.asked.push(options);
      return this.files.filter(f => !options.query || matchesDownload(f, options.query)).slice(0, limit);
    },
    async remove(id) { this.files = this.files.filter(f => f.id !== id); },
    async clear() { this.files = []; },
  };
}

test('downloads: a part shows at a time, and the list is followed only while it is open', async () => {
  const downloads = fakeDownloads(Array.from({ length: 80 }, (_, i) => ({ id: `f${i}`, name: `f${i}.zip`, url: 'https://files.example/', time: at(17, 9) - i })));
  const list = new DownloadList({ downloads, now: () => NOW });
  assert.equal(downloads.followed, false);
  await list.search();
  assert.deepEqual([list.days[0].items.length, list.ended], [30, false]);
  await list.more();
  await list.more();
  assert.deepEqual([list.days[0].items.length, list.ended], [80, true]);
  downloads.files = [{ id: 'new', name: 'new.pdf', url: 'https://files.example/', time: 0 }, ...downloads.files];
  downloads.change();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(list.days[0].items[0].id, 'new');
  assert.equal(downloads.asked.at(-1).check, false, 'files are looked for on opening, not at every change');
  await list.search('new.pdf');
  assert.equal(list.days[0].items.length, 1);
  await list.search('');
  await list.remove({ id: 'new' });
  assert.equal(list.days[0].items[0].id, 'f0');
  await list.clear();
  assert.equal(list.days.length, 0);
  list.stop();
  assert.equal(downloads.followed, false);
});

test('closed tabs: newest first, found by any of their pages, and followed while the list shows', async () => {
  const closed = new MockClosedTabs(), list = new ClosedTabList({ closed, now: () => NOW });
  const page = name => ({ url: `https://${name}.example/`, title: name });
  closed.close({ time: at(16, 9), pages: [page('old')] });
  closed.close({ time: at(17, 9), pages: [page('front'), page('behind')] });
  await list.search();
  const names = () => list.days.map(d => [d.label, d.items.map(i => i.pages[0].title)]);
  assert.deepEqual(names(), [['Today', ['front']], ['Yesterday', ['old']]]);
  assert.equal(list.ended, true);
  closed.close({ time: at(17, 10), pages: [page('new')] });
  assert.deepEqual(names()[0], ['Today', ['new', 'front']]);
  await list.search('behind');
  assert.deepEqual(names(), [['Today', ['front']]], 'a window by a tab that was not in front');
  list.remove(list.days[0].items[0]);
  await list.search('');
  assert.deepEqual(names(), [['Today', ['new']], ['Yesterday', ['old']]]);
  list.clear();
  assert.deepEqual(names(), []);
  list.stop();
  closed.close({ time: at(17, 11), pages: [page('later')] });
  assert.deepEqual(names(), [], 'not followed once it is gone');
});

test('a download is found by its name and its site', () => {
  const file = { name: 'Holiday Photos.zip', url: 'https://drive.example.com/x' };
  assert.ok(matchesDownload(file, 'photos example'));
  assert.ok(!matchesDownload(file, 'photos other'));
});
