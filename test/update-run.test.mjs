import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { UpdateRun } from '../src/core/update-run.mjs';
import { FirefoxUpdater } from '../src/hosts/firefox/updater.mjs';

const FOUND = { version: '154.0.0', url: 'page', installer: { url: 'file', size: 4, sha256: 'x' } };

// A host whose download ends when the test says so.
function setup({ run = async () => true } = {}) {
  const calls = [], given = {};
  const update = {
    get: (installer, { onPart, signal }) => { calls.push('get'); return new Promise((resolve, reject) => Object.assign(given, { onPart, signal, resolve, reject })); },
    run: async (file, installer) => { calls.push(`run ${file} ${installer.url}`); return run(); },
  };
  const updates = new UpdateRun({ update }), seen = [];
  updates.on(({ stage }) => { if (seen.at(-1) !== stage) seen.push(stage); });
  return { updates, calls, given, seen };
}

test('from the offer to the restart', async () => {
  const { updates, calls, given, seen } = setup();
  updates.offer(FOUND);
  const got = updates.get();
  given.onPart(0.254);
  assert.equal(updates.state.part, 0.254);
  given.onPart(0.2541);
  assert.equal(updates.state.part, 0.254, 'nothing new to show');
  updates.offer(FOUND);
  assert.equal(updates.state.stage, 'getting', 'the hourly check finds it again');
  given.resolve('new.exe');
  await got;
  await updates.restart();
  assert.deepEqual(seen, ['offer', 'getting', 'ready', 'closing']);
  assert.deepEqual(calls, ['get', 'run new.exe file']);
});

test('it can be stopped, and what comes in after that is nothing', async () => {
  const { updates, given } = setup();
  updates.offer(FOUND);
  const got = updates.get();
  updates.stop();
  assert.ok(given.signal.aborted);
  given.onPart(0.5);
  given.resolve('new.exe');
  await got;
  assert.deepEqual([updates.state.stage, updates.state.part], ['offer', 0]);
});

test('a download that fails says why, and can be tried again', async () => {
  const { updates, given, calls } = setup();
  updates.offer(FOUND);
  let got = updates.get();
  given.reject(Object.assign(new Error('x'), { reason: 'Not the new Vitre' }));
  await got;
  assert.deepEqual([updates.state.stage, updates.state.reason], ['failed', 'Not the new Vitre']);
  got = updates.get();
  given.reject(new Error('offline'));
  await got;
  assert.equal(updates.state.reason, 'The new Vitre could not be downloaded');
  assert.equal(calls.length, 2);
});

test('who stays, or has to close something first, can restart later', async () => {
  const stays = setup({ run: async () => false }), blocked = setup({ run: async () => { throw Object.assign(new Error('x'), { reason: 'Close it first' }); } });
  for (const { updates, given } of [stays, blocked]) {
    updates.offer(FOUND);
    const got = updates.get();
    given.resolve('new.exe');
    await got;
    await updates.restart();
    assert.equal(updates.state.stage, 'ready');
  }
  assert.equal(blocked.updates.state.reason, 'Close it first');
});

test('without a host that can, or an installer, there is only the page', async () => {
  const none = new UpdateRun({}), { updates, calls } = setup();
  none.offer(FOUND);
  updates.offer({ ...FOUND, installer: null });
  for (const run of [none, updates]) { assert.ok(!run.byItself); await run.get(); assert.equal(run.state.stage, 'offer'); }
  assert.deepEqual(calls, []);
});

// ---- The files, on Firefox

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = Uint8Array.from([1, 2, 3, 4, 5]);

function fakeWindow({ sends = [bytes.slice(0, 2), bytes.slice(2)], ok = true, os = 'WINNT' } = {}) {
  const files = new Map(), log = { fetched: 0 };
  const ages = new Map(), IOUtils = {
    async getChildren(folder) { return [...files.keys()].filter(name => name.startsWith(`${folder}/`)); }, async stat(path) { return { lastModified: Date.now() - (ages.get(path) ?? 0) }; },
    async exists(path) { return files.has(path); }, async computeHexDigest(path) { return sha(files.get(path)); },
    async remove(path) { files.delete(path); },
    async makeDirectory() {}, async createUniqueFile(folder, name) { files.set(`${folder}/${name}`, new Uint8Array()); return `${folder}/${name}`; },
    async write(path, data) { files.set(path, Uint8Array.from([...files.get(path), ...data])); }, async move(from, to) { files.set(to, files.get(from)); files.delete(from); },
  };
  const win = { IOUtils, Services: { appinfo: { OS: os } }, PathUtils: { tempDir: '/t', localProfileDir: '/home/ada/.cache/profile', join: (...parts) => parts.join('/') }, async fetch() { log.fetched++; return { ok, status: ok ? 200 : 404, body: sends }; } };
  return { files, ages, log, updater: new FirefoxUpdater(win) };
}
const installer = { url: 'https://github.com/a/b/releases/download/v1/Vitre-setup.exe', size: bytes.length, sha256: sha(bytes) };

test('the installer is kept once it is all there, and not fetched a second time', async () => {
  const { files, ages, log, updater } = fakeWindow(), parts = [], old = '/t/vitre-update/Vitre-setup-old.exe', others = '/t/vitre-update/part-2';
  files.set(old, bytes);
  files.set(others, bytes);
  ages.set(old, 2 * 60 * 60 * 1000);
  const path = await updater.get(installer, { onPart: part => parts.push(part) });
  assert.deepEqual([...files.keys()], [others, path], 'an old one is gone, what another window downloads is not');
  assert.deepEqual([...files.get(path)], [...bytes]);
  assert.deepEqual(parts, [0.4, 1]);
  assert.equal(await updater.get(installer), path);
  assert.equal(log.fetched, 1);
});

test('on Linux, where everybody shares one folder for such files, it goes to the user\'s own', async () => {
  assert.match(await fakeWindow().updater.get(installer), /^\/t\/vitre-update\//);
  assert.match(await fakeWindow({ os: 'Linux' }).updater.get(installer), /^\/home\/ada\/\.cache\/profile\/vitre-update\//);
});

test('what is not the installer is thrown away', async () => {
  for (const sends of [[Uint8Array.from([9, 9, 9, 9, 9])], [bytes.slice(0, 3)], [bytes, bytes]]) {
    const { files, updater } = fakeWindow({ sends });
    await assert.rejects(updater.get(installer), { reason: 'What arrived is not the new Vitre' });
    assert.equal(files.size, 0);
  }
  await assert.rejects(fakeWindow({ ok: false }).updater.get(installer), /404/);
});
