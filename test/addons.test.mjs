import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAddons, bundledAddons, fetchAddons, cachedPath, currentRelease } from '../scripts/addons.mjs';

const sha = s => createHash('sha256').update(s).digest('hex');
const temp = () => mkdtempSync(join(tmpdir(), 'vitre-addons-test-'));
const pinned = body => ({ id: 'a@b', name: 'Test', version: '1.0', url: 'https://addons.mozilla.org/x.xpi', sha256: sha(body) });
const quiet = () => {};

test('the pinned list is uBlock Origin from addons.mozilla.org', () => {
  const [ublock, ...rest] = readAddons();
  assert.equal(rest.length, 0, 'uBlock Origin is the only built-in blocker');
  assert.equal(ublock.id, 'uBlock0@raymondhill.net');
  assert.match(ublock.url, /^https:\/\/addons\.mozilla\.org\/firefox\/downloads\/file\/\d+\/ublock_origin-[\d.]+\.xpi$/);
  assert.ok(ublock.url.includes(ublock.version), 'the url and the version agree');
  assert.match(ublock.sha256, /^[0-9a-f]{64}$/);
  assert.equal(ublock.privateBrowsing, true);
});

test('a list entry from anywhere but addons.mozilla.org, or with a bad hash, is refused', () => {
  const dir = temp();
  const write = addon => { const p = join(dir, `${Math.random()}.json`); writeFileSync(p, JSON.stringify({ addons: [addon] })); return p; };
  assert.throws(() => readAddons(write({ ...pinned('x'), url: 'https://example.com/x.xpi' })), /addons\.mozilla\.org/);
  assert.throws(() => readAddons(write({ ...pinned('x'), sha256: 'abc' })), /64 hex/);
  assert.throws(() => readAddons(write({ ...pinned('x'), version: '' })), /no version/);
});

test('a download is kept only when it matches its pin', async () => {
  const cache = temp();
  const good = pinned('signed bytes');
  const reply = body => async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(body).buffer });

  await assert.rejects(fetchAddons({ addons: [good], cache, fetchImpl: reply('tampered bytes'), log: quiet }), /does not match its pin/);
  assert.equal(existsSync(cachedPath(good, cache)), false, 'nothing is left behind');

  const [got] = await fetchAddons({ addons: [good], cache, fetchImpl: reply('signed bytes'), log: quiet });
  assert.equal(readFileSync(got.file, 'utf8'), 'signed bytes');

  let calls = 0;
  await fetchAddons({ addons: [good], cache, fetchImpl: async () => { calls++; }, log: quiet });
  assert.equal(calls, 0, 'a good cached copy is not downloaded again');
});

test('the import refuses a missing or changed add-on file', () => {
  const cache = temp();
  const addon = pinned('signed bytes');
  assert.throws(() => bundledAddons({ addons: [addon], cache }), /not downloaded\. Run npm run addons:fetch/);
  writeFileSync(cachedPath(addon, cache), 'swapped');
  assert.throws(() => bundledAddons({ addons: [addon], cache }), /does not match its pin/);
});

test('the pin helper reads the current release from the add-ons site', async () => {
  const fetchImpl = async url => {
    assert.equal(url, 'https://addons.mozilla.org/api/v5/addons/addon/ublock-origin/');
    return { ok: true, json: async () => ({ guid: 'uBlock0@raymondhill.net', current_version: { version: '2.0', file: { url: 'https://addons.mozilla.org/f.xpi', hash: 'sha256:' + 'a'.repeat(64) } } }) };
  };
  assert.deepEqual(await currentRelease('ublock-origin', { fetchImpl }), { id: 'uBlock0@raymondhill.net', version: '2.0', url: 'https://addons.mozilla.org/f.xpi', sha256: 'a'.repeat(64) });
});
