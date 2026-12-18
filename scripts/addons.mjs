// The add-ons built into Vitre (engine/addons.json): Mozilla's signed releases, pinned by
// checksum. The import puts them in Firefox's distribution/extensions, and Firefox installs
// them into every new profile.
//
//   npm run addons:fetch           download what is missing into engine/cache/addons
//   npm run addons:pin -- <slug>   print the current release's version, url and sha256
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CACHE, ENGINE } from './engine-lib.mjs';

export const ADDONS_CACHE = join(CACHE, 'addons');
const AMO_API = 'https://addons.mozilla.org/api/v5/addons/addon/';

export function readAddons(path = join(ENGINE, 'addons.json')) {
  const { addons } = JSON.parse(readFileSync(path, 'utf8'));
  for (const a of addons) {
    for (const key of ['id', 'name', 'version', 'url', 'sha256']) {
      if (typeof a[key] !== 'string' || !a[key]) throw new Error(`engine/addons.json: ${a.name ?? a.id ?? 'an add-on'} has no ${key}`);
    }
    if (!/^[0-9a-f]{64}$/.test(a.sha256)) throw new Error(`engine/addons.json: ${a.name}'s sha256 is not 64 hex digits`);
    if (!a.url.startsWith('https://addons.mozilla.org/')) throw new Error(`engine/addons.json: ${a.name} must come from addons.mozilla.org, where Mozilla signs it`);
  }
  return addons;
}

export const cachedPath = (addon, cache = ADDONS_CACHE) => join(cache, `${addon.id}-${addon.version}.xpi`);

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// The add-ons with their cached files, each checked against its pin. Throws when one is
// missing or does not match, naming the command that fixes it.
export function bundledAddons({ addons = readAddons(), cache = ADDONS_CACHE } = {}) {
  return addons.map(addon => {
    const file = cachedPath(addon, cache);
    if (!existsSync(file)) throw new Error(`${addon.name} ${addon.version} is not downloaded. Run npm run addons:fetch.`);
    const actual = sha256(readFileSync(file));
    if (actual !== addon.sha256) throw new Error(`${file} does not match its pin\n  expected ${addon.sha256}\n  actual   ${actual}`);
    return { ...addon, file };
  });
}

// Downloads each missing add-on, and keeps it only if its checksum matches the pin.
export async function fetchAddons({ addons = readAddons(), cache = ADDONS_CACHE, fetchImpl = fetch, log = console.log } = {}) {
  mkdirSync(cache, { recursive: true });
  for (const addon of addons) {
    const file = cachedPath(addon, cache);
    if (existsSync(file) && sha256(readFileSync(file)) === addon.sha256) { log(`${addon.name} ${addon.version}: already downloaded`); continue; }
    log(`${addon.name} ${addon.version}: downloading ${addon.url}`);
    const res = await fetchImpl(addon.url);
    if (!res.ok) throw new Error(`${addon.name}: download failed, HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const actual = sha256(bytes);
    if (actual !== addon.sha256) throw new Error(`${addon.name}: the download does not match its pin\n  expected ${addon.sha256}\n  actual   ${actual}`);
    writeFileSync(file + '.part', bytes);
    rmSync(file, { force: true });
    renameSync(file + '.part', file);
    log(`${addon.name} ${addon.version}: checksum verified`);
  }
  return bundledAddons({ addons, cache });
}

// What to write into engine/addons.json for the current release of an add-on.
export async function currentRelease(slug, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(AMO_API + encodeURIComponent(slug) + '/');
  if (!res.ok) throw new Error(`${slug}: HTTP ${res.status}`);
  const info = await res.json();
  const v = info.current_version;
  const [algo, hash] = String(v.file.hash).split(':');
  if (algo !== 'sha256') throw new Error(`${slug}: unexpected hash ${v.file.hash}`);
  return { id: info.guid, version: v.version, url: v.file.url, sha256: hash };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [command = 'fetch', slug] = process.argv.slice(2);
  if (command === 'pin') {
    if (!slug) throw new Error('Usage: npm run addons:pin -- <slug>');
    console.log(JSON.stringify(await currentRelease(slug), null, 2));
  } else {
    await fetchAddons();
  }
}
