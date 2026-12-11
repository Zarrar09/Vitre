import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVersion, isNewer, releaseFrom, UpdateChecker, DAY, RELEASES_PAGE } from '../src/core/updates.mjs';
import { Settings } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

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
  assert.deepEqual(releaseFrom(reply('v154.0.0')), { version: '154.0.0', url: `${RELEASES_PAGE}tag/v154.0.0` });
  assert.equal(releaseFrom(reply('v154.0.0', { draft: true })), null);
  assert.equal(releaseFrom(reply('v154.0.0', { prerelease: true })), null);
  assert.equal(releaseFrom(reply('nightly')), null);
  assert.equal(releaseFrom(reply('v154.0.0', { html_url: 'https://evil.example/Vitre/releases/' })), null);
  assert.equal(releaseFrom(reply('v154.0.0', { html_url: 'https://github.com/Zarrar09/Vitre/releasesX' })), null);
  assert.equal(releaseFrom(null), null);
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
  assert.deepEqual(await checker.check(), { version: '154.0.0', url: `${RELEASES_PAGE}tag/v154.0.0` });
  assert.equal(await checker.check(), null, 'same day');
  clock.now += DAY - 1;
  assert.equal(await checker.check(), null);
  clock.now += 1;
  assert.ok(await checker.check());
  assert.equal(calls.requests, 2);
  assert.equal(calls.found.length, 2);
});

test('a clock moved backwards does not stop checks for days', async () => {
  const { checker, calls, clock } = setup();
  await checker.check();
  clock.now -= 5 * DAY;
  await checker.check();
  assert.equal(calls.requests, 2);
});

test('a failed request is tried again on the next round', async () => {
  const { checker, calls, prefs } = setup({ latest: new Error('offline') });
  assert.equal(await checker.check(), null);
  assert.equal(prefs.get('state.updateCheckedAt'), undefined);
  assert.equal(await checker.check(), null);
  assert.equal(calls.requests, 2);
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
