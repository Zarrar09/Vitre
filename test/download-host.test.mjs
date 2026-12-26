import test from 'node:test';
import assert from 'node:assert/strict';
import { FirefoxDownloads } from '../src/hosts/firefox/downloads.mjs';
import { DownloadBook, downloadState } from '../src/hosts/firefox/download-book.mjs';

const MB = 1024 * 1024;
const settled = () => new Promise(resolve => setTimeout(resolve));

// A download as Firefox has it, as far as the host looks at one.
function download(name, state = {}) {
  return {
    source: { url: `https://files.example/${name}` }, target: { path: `C:\\Files\\${name}`, size: 0 }, startTime: new Date(1000),
    stopped: false, succeeded: false, canceled: false, error: null, hasPartialData: false, hasProgress: true, totalBytes: 100 * MB, currentBytes: 0, speed: 0,
    ...state,
  };
}

// Firefox's list of them, which tells its view of all it has when that is added.
function firefoxList(...had) {
  const all = [...had];
  let view = null;
  return {
    getAll: async () => [...all],
    addView: v => { view = v; for (const d of all) v.onDownloadAdded(d); },
    removeView: () => { view = null; },
    add: d => { all.push(d); view.onDownloadAdded(d); },
    set: (d, state) => { Object.assign(d, state); view.onDownloadChanged(d); },
    drop: d => { all.splice(all.indexOf(d), 1); view.onDownloadRemoved(d); },
  };
}

async function hostWith(list) {
  const host = new FirefoxDownloads({ getList: async () => list, PUBLIC: 'public', PRIVATE: 'private' }, { isPrivate: true });
  const told = [];
  for (const type of ['start', 'list', 'move']) host.on(type, () => told.push(type));
  await settled();
  return { host, told, names: () => host.underWay().map(d => `${d.name} ${d.state}`) };
}

test('What state a download is in', () => {
  const state = more => downloadState(download('a.zip', { stopped: true, ...more }));
  assert.equal(downloadState(download('a.zip')), 'running');
  assert.equal(state({ succeeded: true }), 'done');
  assert.equal(state({ succeeded: true, target: { path: 'a', exists: false } }), 'missing');
  assert.equal(state({ canceled: true, hasPartialData: true }), 'paused');
  assert.equal(state({ canceled: true }), 'cancelled');
  assert.equal(state({ error: { becauseSourceFailed: true } }), 'failed');
  assert.equal(state({ error: { becauseBlockedByReputationCheck: true }, hasBlockedData: true }), 'blocked');
});

test('The book tells one that got further from one that changed, and keeps how fast it was', () => {
  let now = 5000;
  const book = new DownloadBook({ now: () => now }), d = download('film.mp4');
  assert.equal(book.note(d), false);
  Object.assign(d, { currentBytes: 50 * MB, speed: 4 * MB });
  now = 6000;
  assert.equal(book.note(d), true);
  const info = book.info(d);
  assert.deepEqual([info.name, info.movedAt, info.speed, info.trail.part], ['film.mp4', 6000, 4 * MB, 0.5]);
  now = 9000;
  assert.equal(book.note(d), true);
  assert.equal(book.info(d).movedAt, 6000);          // nothing came in, so it waits
  Object.assign(d, { stopped: true, canceled: true, hasPartialData: true });
  assert.equal(book.note(d), false);
  assert.deepEqual([book.info(d).state, book.info(d).speed, book.info(d).id], ['paused', 0, info.id]);
  assert.equal(book.find(info.id), d);
});

test('Those under way are the running and the paused ones, the one that began last first', async () => {
  const old = download('old.iso', { stopped: true, canceled: true, hasPartialData: true, startTime: new Date(500) });
  const list = firefoxList(old, download('done.pdf', { stopped: true, succeeded: true }));
  const { host, names } = await hostWith(list), film = download('film.mp4');
  assert.deepEqual(names(), ['old.iso paused']);
  list.add(film);
  assert.deepEqual(names(), ['film.mp4 running', 'old.iso paused']);
  list.set(film, { stopped: true, canceled: true, hasPartialData: true });
  assert.deepEqual(names(), ['film.mp4 paused', 'old.iso paused']);
  list.set(film, { stopped: false, canceled: false });
  list.set(film, { stopped: true, succeeded: true });
  list.drop(old);
  assert.deepEqual(names(), []);
  host.dispose();
});

test('Getting further is told of together, and what changes the list at once', async () => {
  const list = firefoxList(), { host, told } = await hostWith(list), film = download('film.mp4'), song = download('song.mp3');
  list.add(film); list.add(song);
  assert.deepEqual(told, ['start', 'list', 'start', 'list']);
  told.length = 0;
  for (const loaded of [1, 2, 3]) for (const d of [film, song]) list.set(d, { currentBytes: loaded * MB, speed: MB });
  assert.deepEqual(told, []);
  await new Promise(resolve => setTimeout(resolve, 260));
  assert.deepEqual(told, ['move']);
  list.set(film, { stopped: true, succeeded: true });
  assert.deepEqual(told, ['move', 'list']);
  host.dispose();
});

test('The list is asked for by kind and by words', async () => {
  const over = (name, endTime) => download(name, { stopped: true, succeeded: true, endTime });
  const { host } = await hostWith(firefoxList(over('Harbour.jpg', 1), over('Paper.pdf', 3), over('Dunes.png', 2)));
  const found = async options => (await host.recent(10, options)).map(d => d.name);
  assert.deepEqual(await found(), ['Paper.pdf', 'Dunes.png', 'Harbour.jpg']);
  assert.deepEqual(await found({ kind: 'photo' }), ['Dunes.png', 'Harbour.jpg']);
  assert.deepEqual(await found({ kind: 'photo', query: 'harb' }), ['Harbour.jpg']);
  host.dispose();
});

test('Cancelling throws away what came in, and pausing does not', async () => {
  const done = [], film = download('film.mp4', { cancel: async () => done.push('cancel'), removePartialData: async () => done.push('remove'), start: async () => done.push('start') });
  const { host } = await hostWith(firefoxList(film)), [{ id }] = host.underWay();
  host.pause(id); await settled(); host.retry(id); await settled(); host.cancel(id); await settled();
  assert.deepEqual(done, ['cancel', 'start', 'cancel', 'remove']);
  host.openWhenDone(id, true);
  assert.equal(film.launchWhenSucceeded, true);
  host.dispose();
});
