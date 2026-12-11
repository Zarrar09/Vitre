import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isEsrVersion, parseVersion, compareVersions, channelOf, esrReleases, findUpdates, releaseUrls,
  sourceChecksum, buildPin, extractSection, issueTitle, issueBody, fetchText,
} from '../scripts/esr-lib.mjs';

const PIN = {
  product: 'firefox',
  version: '153.9.0esr',
  channel: 'esr153',
  source: 'https://archive.mozilla.org/pub/firefox/releases/153.9.0esr/source/firefox-153.9.0esr.source.tar.xz',
  sha256: 'ddfc6ee6a3c1ee1af70630a09e1273325dfaec3de3ee42dd56e0c5397b04fd56',
  checksums: 'https://archive.mozilla.org/pub/firefox/releases/153.9.0esr/SHA256SUMS',
};

const entry = (version, date, category = 'esr') => ({ build_number: 1, category, date, product: 'firefox', version });

// The shape of https://product-details.mozilla.org/1.0/firefox.json, cut down.
const RELEASES = {
  releases: {
    'firefox-115.47.0esr': entry('115.47.0', '2026-01-13'),
    'firefox-152.0.6': entry('152.0.6', '2026-07-14', 'stability'),
    'firefox-153.0': entry('153.0', '2026-07-21', 'major'),
    'firefox-153.0b1': entry('153.0b1', '2026-06-17', 'dev'),
    'firefox-153.0esr': entry('153.0', '2026-07-21'),
    'firefox-153.5.0esr': entry('153.5.0', '2026-10-13'),
    'firefox-153.5.1esr': entry('153.5.1', '2026-10-20'),
    'firefox-153.9.0esr': entry('153.9.0', '2026-12-08'),
    'firefox-153.10.0esr': entry('153.10.0', '2027-01-05'),
    'firefox-153.10.1esr': entry('153.10.1', '2027-01-09'),
  },
};
const VERSIONS = { FIREFOX_ESR: '153.10.1esr', FIREFOX_ESR115: '115.47.0esr', FIREFOX_ESR_NEXT: '', FIREFOX_NIGHTLY: '164.0a1' };

test('ESR versions are parsed and compared as numbers', () => {
  assert.deepEqual(parseVersion('153.9.0esr'), { major: 153, minor: 9, patch: 0 });
  assert.deepEqual(parseVersion('153.0esr'), { major: 153, minor: 0, patch: 0 });
  assert.equal(channelOf('153.9.0esr'), 'esr153');
  assert.ok(compareVersions('153.10.0esr', '153.9.0esr') > 0);
  assert.ok(compareVersions('153.5.1esr', '153.5.0esr') > 0);
  assert.ok(compareVersions('154.0.0esr', '153.99.9esr') > 0);
  assert.equal(compareVersions('153.0esr', '153.0.0esr'), 0);
  assert.throws(() => parseVersion('153.9.0'), /Not an ESR version/);
});

test('only ESR versions are recognised', () => {
  for (const v of ['153.9.0esr', '153.0esr', '115.47.0esr']) assert.ok(isEsrVersion(v), v);
  for (const v of ['153.9.0', '153.0b1', '164.0a1', '', 'esr', null, undefined]) assert.ok(!isEsrVersion(v), String(v));
});

test('esrReleases keeps ESR entries in version order', () => {
  assert.deepEqual(esrReleases(RELEASES).map(r => r.version), [
    '115.47.0esr', '153.0esr', '153.5.0esr', '153.5.1esr', '153.9.0esr', '153.10.0esr', '153.10.1esr',
  ]);
  assert.equal(esrReleases(RELEASES).find(r => r.version === '153.10.0esr').date, '2027-01-05');
  assert.throws(() => esrReleases({}), /no releases/);
});

test('newer point releases on the pinned branch are found, oldest first', () => {
  const u = findUpdates(PIN, RELEASES, VERSIONS);
  assert.deepEqual(u.newer.map(r => r.version), ['153.10.0esr', '153.10.1esr']);
  assert.equal(u.latest, '153.10.1esr');
  assert.equal(u.channel, 'esr153');
  assert.deepEqual(u.newerBranches, []);
});

test('nothing is reported when the pin is the latest', () => {
  const u = findUpdates({ ...PIN, version: '153.10.1esr' }, RELEASES, VERSIONS);
  assert.deepEqual(u.newer, []);
  assert.equal(u.latest, '153.10.1esr');
});

test('a pin ahead of the release list reports nothing', () => {
  assert.deepEqual(findUpdates({ ...PIN, version: '153.11.0esr' }, RELEASES, VERSIONS).newer, []);
});

test('older branches and other channels are not point releases of the pin', () => {
  const u = findUpdates(PIN, RELEASES, VERSIONS);
  assert.ok(!u.newer.some(r => r.version.startsWith('115.')));
  assert.deepEqual(u.newerBranches, []);
});

test('a newer ESR branch is reported separately from point releases', () => {
  const next = { ...VERSIONS, FIREFOX_ESR_NEXT: '165.0esr' };
  const u = findUpdates(PIN, RELEASES, next);
  assert.deepEqual(u.newer.map(r => r.version), ['153.10.0esr', '153.10.1esr']);
  assert.deepEqual(u.newerBranches, [{ major: 165, channel: 'esr165', latest: '165.0esr' }]);

  // After the switch FIREFOX_ESR names the new branch and the release list has it too.
  const moved = {
    releases: { ...RELEASES.releases, 'firefox-165.0esr': entry('165.0', '2027-06-01'), 'firefox-165.1.0esr': entry('165.1.0', '2027-06-15') },
  };
  const u2 = findUpdates(PIN, moved, { ...VERSIONS, FIREFOX_ESR: '165.1.0esr', FIREFOX_ESR_NEXT: '' });
  assert.deepEqual(u2.newerBranches, [{ major: 165, channel: 'esr165', latest: '165.1.0esr' }]);
});

test('urls follow the layout of archive.mozilla.org', () => {
  assert.deepEqual(releaseUrls('153.9.0esr'), { source: PIN.source, checksums: PIN.checksums });
  assert.throws(() => releaseUrls('153.9.0'), /Not an ESR version/);
});

const SUMS = [
  '87a3d06b0737258f1722ec0453897a5a375ecd69f76aa0cee119e49b400dfdc4  linux-aarch64/en-US/firefox-153.10.0esr.tar.xz',
  '3709d9c6d82c2af9b343cf0cd4acedaeecbc4c923f122a48836ad01aa830c2a0  win64-aarch64/en-US/Firefox Setup 153.10.0esr.exe',
  'AB12D8F8D6D66B2D1F9C4A3E5B7C0D9E1F2A3B4C5D6E7F8091A2B3C4D5E6F708  source/firefox-153.10.0esr.source.tar.xz',
  '1111111111111111111111111111111111111111111111111111111111111111  source/firefox-153.10.0esr.source.tar.xz.asc',
  '',
].join('\n');

test('the source checksum is read from SHA256SUMS', () => {
  assert.equal(sourceChecksum(SUMS, '153.10.0esr'), 'ab12d8f8d6d66b2d1f9c4a3e5b7c0d9e1f2a3b4c5d6e7f8091a2b3c4d5e6f708');
  assert.equal(sourceChecksum(SUMS, '153.9.0esr'), null);
});

test('buildPin rewrites every version dependent field and keeps the rest', () => {
  const next = buildPin(PIN, '153.10.0esr', SUMS);
  assert.deepEqual(next, {
    product: 'firefox',
    version: '153.10.0esr',
    channel: 'esr153',
    source: 'https://archive.mozilla.org/pub/firefox/releases/153.10.0esr/source/firefox-153.10.0esr.source.tar.xz',
    sha256: 'ab12d8f8d6d66b2d1f9c4a3e5b7c0d9e1f2a3b4c5d6e7f8091a2b3c4d5e6f708',
    checksums: 'https://archive.mozilla.org/pub/firefox/releases/153.10.0esr/SHA256SUMS',
  });
  assert.deepEqual(Object.keys(next), Object.keys(PIN));
  assert.equal(PIN.version, '153.9.0esr', 'the old pin is not changed');
});

test('buildPin follows a new branch and refuses a release without a source listed', () => {
  const sums = SUMS.replaceAll('153.10.0esr', '165.0esr');
  assert.equal(buildPin(PIN, '165.0esr', sums).channel, 'esr165');
  assert.throws(() => buildPin(PIN, '153.11.0esr', SUMS), /not listed/);
  assert.throws(() => buildPin(PIN, '153.10.0', SUMS), /Not an ESR version/);
});

const DOC = [
  '# Building',
  '',
  '## 3. Fork build',
  '',
  'Not this.',
  '',
  '## Moving to a new ESR',
  '',
  '1. Run `npm run engine:pin -- <version>`.',
  '2. Import.',
  '',
  '### A subsection',
  '',
  'Not part of the steps.',
  '',
  '## Later section',
  '',
  'Nor this.',
].join('\n');

test('a section is cut out of a document without its heading or its neighbours', () => {
  assert.equal(extractSection(DOC, 'Moving to a new ESR'), '1. Run `npm run engine:pin -- <version>`.\n2. Import.');
  assert.equal(extractSection(DOC, 'Later section'), 'Nor this.');
  assert.throws(() => extractSection(DOC, 'Missing'), /No "## Missing" section/);
});

test('the issue names the version, the checksum and the steps', () => {
  const steps = extractSection(DOC, 'Moving to a new ESR');
  const body = issueBody({
    version: '153.10.0esr', previous: '153.9.0esr', date: '2027-01-05',
    ...releaseUrls('153.10.0esr'), sha256: 'abc123', steps,
  });
  assert.equal(issueTitle('153.10.0esr'), 'Move to Firefox 153.10.0esr');
  assert.ok(body.includes('Firefox 153.10.0esr (2027-01-05)'));
  assert.ok(body.includes('pinned to 153.9.0esr'));
  assert.ok(body.includes('`abc123`'));
  assert.ok(body.includes('npm run engine:pin -- 153.10.0esr'));
  assert.ok(!body.includes('<version>'));
  assert.ok(body.includes('source/firefox-153.10.0esr.source.tar.xz'));
});

test('fetchText retries failures but not a missing file', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    if (url.endsWith('/missing')) return { ok: false, status: 404 };
    if (calls.length < 3) return { ok: false, status: 503 };
    return { ok: true, text: async () => 'hello' };
  });
  const wait = async () => {};
  assert.equal(await fetchText('https://x.test/a', { wait }), 'hello');
  assert.equal(calls.length, 3);
  calls.length = 0;
  await assert.rejects(fetchText('https://x.test/missing', { wait }), e => e.status === 404);
  assert.equal(calls.length, 1);
});
