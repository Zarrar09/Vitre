import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVersion, isNewer, releaseFrom, UpdateChecker, DAY, FILES, RELEASES_PAGE } from '../src/core/updates.mjs';
import { Settings } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { firefoxRelease } from '../src/hosts/firefox/release.mjs';
import { tagOf } from '../scripts/release.mjs';

// A release as GitHub tells of it. Its tag is the one that scripts/release.mjs gives it.
const TAG = tagOf('1.10', '153.9.0');
const reply = (version, extra = {}) => { const tag = extra.tag_name ?? tagOf(version, '153.9.0'); return { name: `Vitre ${version}`, tag_name: tag, html_url: `${RELEASES_PAGE}tag/${tag}`, draft: false, prerelease: false, ...extra }; };
const FOUND = { version: '1.10', tag: TAG, url: `${RELEASES_PAGE}tag/${TAG}`, installer: null };

test('a version of Vitre has two or three small numbers', () => {
  assert.deepEqual(['1.09', '1.10', '2.0', '1.09.2'].map(parseVersion), [[1, 9], [1, 10], [2, 0], [1, 9, 2]]);
  for (const bad of ['', 'latest', '153.9.0', '153.9.0-8', 'v1.09', '1.9b1', '1', '1.2.3.4', null, undefined]) assert.equal(parseVersion(bad), null, String(bad));
});

test('newer compares number by number, and one that is missing is zero', () => {
  for (const [a, b] of [['1.10', '1.09'], ['1.09.1', '1.09'], ['2.0', '1.99'], ['1.10', '1.09.9']]) { assert.ok(isNewer(a, b), `${a} over ${b}`); assert.ok(!isNewer(b, a), `${b} over ${a}`); }
  assert.ok(!isNewer('1.09', '1.09') && !isNewer('1.09.0', '1.09') && !isNewer('153.9.0-9', '1.09') && !isNewer('1.10', ''));
});

test('only published releases on the Vitre page count, and the title says which one it is', () => {
  assert.deepEqual(releaseFrom(reply('1.10')), FOUND);
  for (const odd of [{ draft: true }, { prerelease: true }, { tag_name: 'nightly' }, { name: 'Vitre 153.9.0-8' }, { name: 'Vitre 153.9.0-4, an early trial' }, { name: 'Firefox 1.10' }, { name: null },
    { html_url: 'https://evil.example/Vitre/releases/' }, { html_url: 'https://github.com/Zarrar09/Vitre/releasesX' }]) assert.equal(releaseFrom(reply('1.10', odd)), null, JSON.stringify(odd));
  assert.equal(releaseFrom(null), null);
});

// Word for word what 153.9.0-4 to 153.9.0-8 do with the tag of the latest release. They are out there.
test('copies from before 1.09 hear of every release after theirs', () => {
  const numbers = text => { const match = /^v?(\d+(?:\.\d+){0,3})(?:esr)?(?:-(\d+))?$/.exec(text); return match && [...match[1].split('.').map(Number), Number(match[2] ?? 0)]; };
  const later = (a, b) => { const at = a.findIndex((n, i) => n !== b[i]); return at >= 0 && a[at] > b[at]; };
  const tags = ['v153.9.0-8', ...[['1.09', '153.9.0'], ['1.10', '153.9.0'], ['1.11', '153.10.0'], ['1.99', '153.10.0'], ['2.0', '153.10.0'], ['2.01', '166.0.0']].map(([version, engine]) => tagOf(version, engine))];
  assert.equal(tags[1], 'v153.9.0-9');
  for (const [i, tag] of tags.entries()) if (i) assert.ok(later(numbers(tag), numbers(tags[i - 1])), `${tag} after ${tags[i - 1]}`);
});

const SHA = 'ab'.repeat(32);
const setupFile = (tag, extra = {}) => ({ name: 'Vitre-setup.exe', browser_download_url: `${RELEASES_PAGE}download/${tag}/Vitre-setup.exe`, size: 95782219, digest: `sha256:${SHA}`, ...extra });

test('the installer of a release counts only from its own place and with a checksum', () => {
  const installer = file => releaseFrom(reply('1.10', { assets: [{ name: 'SHA256SUMS' }, file] })).installer;
  assert.deepEqual(installer(setupFile(TAG)), { url: `${RELEASES_PAGE}download/${TAG}/Vitre-setup.exe`, size: 95782219, sha256: SHA });
  for (const wrong of [{ digest: null }, { digest: 'md5:1' }, { digest: `sha256:${SHA}0` }, { size: 0 }, { size: 2 ** 40 }, { size: '9' }, { browser_download_url: 'https://evil.example/Vitre-setup.exe' }]) {
    assert.equal(installer(setupFile(TAG, wrong)), null, JSON.stringify(wrong));
  }
  assert.equal(installer(setupFile('v153.9.0-8')), null, 'from another release');
});

function setup({ latest = reply('1.10'), version = '1.09', on = true, start = 10 * DAY, release = true } = {}) {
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
  assert.deepEqual(await checker.check(), FOUND);
  assert.equal(await checker.check(), null, 'same day');
  clock.now += DAY - 1;
  assert.equal(await checker.check(), null);
  clock.now += 1;
  assert.ok(await checker.check());
  assert.equal(calls.requests, 2);
  assert.equal(calls.found.length, 2);
});

test('what was found is known at the next start, with its installer', async () => {
  const { checker, calls, prefs } = setup({ latest: reply('1.10', { assets: [setupFile(TAG)] }) });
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
  const off = setup({ on: false }), dismissed = setup(), newest = setup({ version: '1.10' }), offline = setup({ latest: new Error('offline') });
  dismissed.checker.dismiss('1.10');
  for (const { checker, calls } of [off, dismissed]) { assert.equal((await checker.ask()).version, '1.10'); assert.equal(calls.found.length, 1); }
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
  const data = reply('1.10', { assets: Object.values(FILES).map((name, i) => ({ ...setupFile(TAG), name, size: i + 1, browser_download_url: `${RELEASES_PAGE}download/${TAG}/${name}` })) });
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
  const fetch = async () => ({ ok: status === 200, status, json: async () => (status === 200 ? reply('1.10') : { message: 'API rate limit exceeded' }) });
  const host = firefoxRelease({ Services: { appinfo: { OS: 'Linux' }, prefs: { getStringPref: () => '1.09' } }, fetch });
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
  for (const latest of [reply('1.09'), reply('1.01'), null, reply('1.10', { draft: true })]) {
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
  const again = new UpdateChecker({ settings, prefs, release: { version: '1.09', latest: async () => { requests++; return null; } },
    now: () => first.clock.now + 60_000, onFound: r => found.push(r), timer: () => () => {} });
  again.start();
  assert.deepEqual(found.map(r => r.version), ['1.10']);
  assert.equal(requests, 0);
});

test('once updated to that release, the stored notice is gone', async () => {
  const first = setup();
  await first.checker.check();
  const found = [];
  const after = new UpdateChecker({ settings: first.settings, prefs: first.prefs, release: { version: '1.10', latest: async () => null },
    now: () => first.clock.now, onFound: r => found.push(r), timer: () => () => {} });
  after.start();
  assert.deepEqual(found, []);
});

test('Later hides a release for good, a newer one shows again', async () => {
  let version = '1.10';
  const { checker, calls, clock } = setup({ latest: () => reply(version) });
  await checker.check();
  checker.dismiss('1.10');
  clock.now += DAY;
  assert.equal(await checker.check(), null);
  version = '1.11';
  clock.now += DAY;
  assert.equal((await checker.check()).version, '1.11');
  assert.deepEqual(calls.found.map(r => r.version), ['1.10', '1.11']);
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
