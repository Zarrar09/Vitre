import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVersion, isNewer, releaseFrom, UpdateChecker, DAY, FILES, RELEASES_PAGE } from '../src/core/updates.mjs';
import { Settings } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { firefoxRelease } from '../src/hosts/firefox/release.mjs';

const reply = (tag, extra = {}) => ({ tag_name: tag, html_url: `${RELEASES_PAGE}tag/${tag}`, draft: false, prerelease: false, ...extra });

test('versions parse with an optional v, esr suffix and Vitre revision', () => {
  assert.deepEqual(parseVersion('v153.9.0-2'), { parts: [153, 9, 0], revision: 2 });
  assert.deepEqual(parseVersion('153.9.0esr'), { parts: [153, 9, 0], revision: 0 });
  assert.deepEqual(parseVersion('154.0'), { parts: [154, 0], revision: 0 });
  for (const bad of ['', 'latest', '153.9.0b1', '1.2.3.4.5', null, 'v153..0']) assert.equal(parseVersion(bad), null, String(bad));
});

test('newer compares numbers, missing parts as zero, then the revision', () => {
  assert.ok(isNewer('153.10.0', '153.9.0'));
  assert.ok(isNewer('154.0', '153.9.0'));
  assert.ok(isNewer('153.9.0-1', '153.9.0'));
  assert.ok(isNewer('153.9.1', '153.9.0-3'));
  assert.ok(!isNewer('153.9.0', '153.9.0'));
  assert.ok(!isNewer('153.9', '153.9.0'));
  assert.ok(!isNewer('153.8.9', '153.9.0'));
  assert.ok(!isNewer('153.9.0', '153.9.0-1'));
  assert.ok(!isNewer('garbage', '153.9.0'));
});

test('only published releases on the Vitre page count', () => {
  assert.deepEqual(releaseFrom(reply('v154.0.0')), { version: '154.0.0', url: `${RELEASES_PAGE}tag/v154.0.0`, installer: null });
  assert.equal(releaseFrom(reply('v154.0.0', { draft: true })), null);
  assert.equal(releaseFrom(reply('v154.0.0', { prerelease: true })), null);
  assert.equal(releaseFrom(reply('nightly')), null);
  assert.equal(releaseFrom(reply('v154.0.0', { html_url: 'https://evil.example/Vitre/releases/' })), null);
  assert.equal(releaseFrom(reply('v154.0.0', { html_url: 'https://github.com/Zarrar09/Vitre/releasesX' })), null);
  assert.equal(releaseFrom(null), null);
});

const SHA = 'ab'.repeat(32);
const setupFile = (tag, extra = {}) => ({ name: 'Vitre-setup.exe', browser_download_url: `${RELEASES_PAGE}download/${tag}/Vitre-setup.exe`, size: 95782219, digest: `sha256:${SHA}`, ...extra });

test('the installer of a release counts only from its own place and with a checksum', () => {
  const installer = file => releaseFrom(reply('v154.0.0', { assets: [{ name: 'SHA256SUMS' }, file] })).installer;
  assert.deepEqual(installer(setupFile('v154.0.0')), { url: `${RELEASES_PAGE}download/v154.0.0/Vitre-setup.exe`, size: 95782219, sha256: SHA });
  for (const wrong of [{ digest: null }, { digest: 'md5:1' }, { digest: `sha256:${SHA}0` }, { size: 0 }, { size: 2 ** 40 }, { size: '9' }, { browser_download_url: 'https://evil.example/Vitre-setup.exe' }]) {
    assert.equal(installer(setupFile('v154.0.0', wrong)), null, JSON.stringify(wrong));
  }
  assert.equal(installer(setupFile('v153.0.0')), null, 'from another release');
});

function setup({ latest = reply('v154.0.0'), version = '153.9.0', on = true, start = 10 * DAY, release = true } = {}) {
  const prefs = new MemoryPrefs();
  const settings = new Settings(prefs, SCHEMA, { version: 1 });
  if (!on) settings.set('updates.check', false);
  const clock = { now: start };
  const calls = { requests: 0, found: [], cleared: 0, timers: 0 };
  const source = {
    version,
    async latest() {
      calls.requests++;
      if (latest instanceof Error) throw latest;
      return typeof latest === 'function' ? latest() : latest;
    },
  };
  const checker = new UpdateChecker({
    settings, prefs, release: release ? source : null, now: () => clock.now,
    onFound: r => calls.found.push(r), onClear: () => calls.cleared++,
    timer: () => { calls.timers++; return () => {}; },
  });
  return { prefs, settings, clock, calls, checker, source };
}

test('no request at all when the check is off', async () => {
  const { checker, calls } = setup({ on: false });
  checker.start();
  assert.equal(await checker.check({ force: true }), null);
  assert.equal(calls.requests, 0);
  assert.deepEqual(calls.found, []);
});

test('a host without a release source never checks or schedules', async () => {
  const { checker, calls } = setup({ release: false });
  checker.start();
  assert.equal(await checker.check({ force: true }), null);
  assert.equal(calls.timers, 0);
});

test('a newer release is found once a day', async () => {
  const { checker, calls, clock } = setup();
  assert.deepEqual(await checker.check(), { version: '154.0.0', url: `${RELEASES_PAGE}tag/v154.0.0`, installer: null });
  assert.equal(await checker.check(), null, 'same day');
  clock.now += DAY - 1;
  assert.equal(await checker.check(), null);
  clock.now += 1;
  assert.ok(await checker.check());
  assert.equal(calls.requests, 2);
  assert.equal(calls.found.length, 2);
});

test('what was found is known at the next start, with its installer', async () => {
  const { checker, calls, prefs } = setup({ latest: reply('v154.0.0', { assets: [setupFile('v154.0.0')] }) });
  await checker.check();
  checker.start();
  assert.equal(calls.found.length, 2);
  assert.deepEqual(calls.found[1], calls.found[0]);
  assert.equal(calls.found[1].installer.sha256, SHA);
  assert.equal(calls.requests, 1, 'without asking again');
  prefs.set('state.updateFound', { ...calls.found[0], installer: { ...calls.found[0].installer, url: 'https://evil.example/a.exe' } });
  checker.start();
  assert.equal(calls.found[2].installer, null, 'and what was written down is read with care');
});

test('who asks is told, though it was dismissed or the check is off', async () => {
  const off = setup({ on: false }), dismissed = setup(), newest = setup({ version: '154.0.0' }), offline = setup({ latest: new Error('offline') });
  dismissed.checker.dismiss('154.0.0');
  for (const { checker, calls } of [off, dismissed]) { assert.equal((await checker.ask()).version, '154.0.0'); assert.equal(calls.found.length, 1); }
  assert.equal(await newest.checker.ask(), null);
  await assert.rejects(offline.checker.ask());
});

test('a clock moved backwards does not stop checks for days', async () => {
  const { checker, calls, clock } = setup();
  await checker.check();
  clock.now -= 5 * DAY;
  await checker.check();
  assert.equal(calls.requests, 2);
});

test('each system finds its own file in a release', () => {
  const data = reply('v154.0.0', { assets: Object.values(FILES).map((name, i) => ({ ...setupFile('v154.0.0'), name, size: i + 1, browser_download_url: `${RELEASES_PAGE}download/v154.0.0/${name}` })) });
  for (const [i, name] of Object.values(FILES).entries()) assert.equal(releaseFrom(data, name).installer.size, i + 1, name);
  assert.equal(releaseFrom({ ...data, assets: data.assets.slice(0, 1) }, FILES.linux).installer, null, 'one that has none leads to the page');
});

test('a failed request is tried again on the next round', async () => {
  const { checker, calls, prefs } = setup({ latest: new Error('offline') });
  assert.equal(await checker.check(), null);
  assert.equal(prefs.get('state.updateCheckedAt'), undefined);
  assert.equal(await checker.check(), null);
  assert.equal(calls.requests, 2);
});

test('a refusal by GitHub is no answer, and what was found before stays', async () => {
  let status = 200;
  const fetch = async () => ({ ok: status === 200, status, json: async () => (status === 200 ? reply('v154.0.0') : { message: 'API rate limit exceeded' }) });
  const host = firefoxRelease({ Services: { appinfo: { version: '153.9.0', OS: 'Linux' } }, fetch }, new MemoryPrefs());
  const { checker, calls, prefs, clock } = setup({ latest: () => host.latest() });
  await checker.check();
  const found = prefs.get('state.updateFound'), at = prefs.get('state.updateCheckedAt');
  status = 403;
  clock.now += DAY;
  assert.equal(await checker.check(), null);
  await assert.rejects(checker.ask(), /403/);
  assert.deepEqual(prefs.get('state.updateFound'), found);
  assert.equal(prefs.get('state.updateCheckedAt'), at);
  status = 200;
  assert.ok(await checker.check(), 'and the next round asks again');
  assert.equal(calls.requests, 4);
});

test('nothing shows for the same or an older release, or a 404', async () => {
  for (const latest of [reply('v153.9.0'), reply('v150.0.0'), null, reply('v154.0.0', { draft: true })]) {
    const { checker, calls } = setup({ latest });
    assert.equal(await checker.check(), null);
    assert.deepEqual(calls.found, []);
  }
});

test('what a check found shows again at the next start without a request', async () => {
  const first = setup();
  await first.checker.check();
  const { prefs } = first;
  const settings = new Settings(prefs, SCHEMA, { version: 1 });
  const found = [];
  let requests = 0;
  const again = new UpdateChecker({ settings, prefs, release: { version: '153.9.0', latest: async () => { requests++; return null; } },
    now: () => first.clock.now + 60_000, onFound: r => found.push(r), timer: () => () => {} });
  again.start();
  assert.deepEqual(found.map(r => r.version), ['154.0.0']);
  assert.equal(requests, 0);
});

test('once updated to that release, the stored notice is gone', async () => {
  const first = setup();
  await first.checker.check();
  const found = [];
  const after = new UpdateChecker({ settings: first.settings, prefs: first.prefs, release: { version: '154.0.0', latest: async () => null },
    now: () => first.clock.now, onFound: r => found.push(r), timer: () => () => {} });
  after.start();
  assert.deepEqual(found, []);
});

test('Later hides a release for good, a newer one shows again', async () => {
  let tag = 'v154.0.0';
  const { checker, calls, clock } = setup({ latest: () => reply(tag) });
  await checker.check();
  checker.dismiss('154.0.0');
  clock.now += DAY;
  assert.equal(await checker.check(), null);
  tag = 'v154.1.0';
  clock.now += DAY;
  assert.equal((await checker.check()).version, '154.1.0');
  assert.deepEqual(calls.found.map(r => r.version), ['154.0.0', '154.1.0']);
});

test('turning the check on checks, turning it off clears the notice', async () => {
  const { settings, calls } = setup({ on: false });
  settings.set('updates.check', true);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(calls.requests, 1);
  assert.equal(calls.found.length, 1);
  settings.set('updates.check', false);
  assert.equal(calls.cleared, 1);
});

test('start checks once and schedules the hourly round; dispose stops it', () => {
  const { checker, calls, settings } = setup();
  let stopped = 0;
  const local = new UpdateChecker({ settings, prefs: new MemoryPrefs(), release: { version: '1', latest: async () => null },
    timer: (fn, ms) => { assert.equal(ms, 3_600_000); return () => stopped++; } });
  local.start();
  local.dispose();
  assert.equal(stopped, 1);
  checker.start();
  assert.equal(calls.timers, 1);
});
