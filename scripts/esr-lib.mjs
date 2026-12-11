// Helpers for following Firefox ESR releases. Everything except fetchText is pure, so the
// parsing can be unit tested with fixture data and without network access.
import { checksumFor } from './firefox-ci.mjs';

export const VERSIONS_URL = 'https://product-details.mozilla.org/1.0/firefox_versions.json';
export const RELEASES_URL = 'https://product-details.mozilla.org/1.0/firefox.json';

const ESR = /^(\d+)\.(\d+)(?:\.(\d+))?esr$/;

export function isEsrVersion(v) {
  return typeof v === 'string' && ESR.test(v);
}

// "153.9.0esr" -> { major: 153, minor: 9, patch: 0 }. The first release of a branch is
// named "153.0esr" and counts as 153.0.0.
export function parseVersion(v) {
  const m = ESR.exec(v);
  if (!m) throw new Error(`Not an ESR version such as 153.9.0esr: ${v}`);
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3] ?? 0) };
}

export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  return (x.major - y.major) || (x.minor - y.minor) || (x.patch - y.patch);
}

export const channelOf = version => `esr${parseVersion(version).major}`;

// Every ESR release in Mozilla's firefox.json, oldest first, as { version, date }.
// Entries are keyed "firefox-<version>esr". The version field inside leaves the suffix
// off, so the key is the name to use.
export function esrReleases(firefoxJson) {
  const releases = firefoxJson?.releases;
  if (!releases || typeof releases !== 'object') throw new Error('firefox.json has no releases');
  const out = [];
  for (const [key, entry] of Object.entries(releases)) {
    const m = /^firefox-(.+)$/.exec(key);
    if (!m || !isEsrVersion(m[1])) continue;
    out.push({ version: m[1], date: entry?.date ?? null });
  }
  return out.sort((a, b) => compareVersions(a.version, b.version));
}

// Compares the pin with Mozilla's data.
//   newer         point releases on the pinned branch that are newer than the pin, oldest first
//   newerBranches ESR branches with a higher major number, each with its latest version
// firefox_versions.json names the current ESR (FIREFOX_ESR) and the one coming next
// (FIREFOX_ESR_NEXT, empty most of the year). Both are looked at, along with firefox.json.
export function findUpdates(pin, firefoxJson, versionsJson) {
  const current = parseVersion(pin.version);
  const all = esrReleases(firefoxJson);
  const newer = all.filter(r => {
    const v = parseVersion(r.version);
    return v.major === current.major && compareVersions(r.version, pin.version) > 0;
  });

  const candidates = all.map(r => r.version);
  for (const [key, value] of Object.entries(versionsJson ?? {})) {
    if (/^FIREFOX_ESR/.test(key) && isEsrVersion(value)) candidates.push(value);
  }
  const latestByMajor = new Map();
  for (const v of candidates) {
    const { major } = parseVersion(v);
    if (major <= current.major) continue;
    if (!latestByMajor.has(major) || compareVersions(v, latestByMajor.get(major)) > 0) latestByMajor.set(major, v);
  }
  const newerBranches = [...latestByMajor.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([major, latest]) => ({ major, channel: `esr${major}`, latest }));

  return {
    current: pin.version,
    channel: channelOf(pin.version),
    newer,
    latest: newer.length ? newer[newer.length - 1].version : pin.version,
    newerBranches,
  };
}

// Where a release keeps its source and checksum list.
export const sourcePath = version => `source/firefox-${version}.source.tar.xz`;

export function releaseUrls(version) {
  parseVersion(version);
  const base = `https://archive.mozilla.org/pub/firefox/releases/${version}`;
  return { source: `${base}/${sourcePath(version)}`, checksums: `${base}/SHA256SUMS` };
}

// The SHA-256 of a release's source tarball from its SHA256SUMS text, or null.
export function sourceChecksum(sums, version) {
  return checksumFor(sums, sourcePath(version));
}

// engine/firefox.json for another version. Keys keep their order; the product stays as it is.
export function buildPin(pin, version, sums) {
  parseVersion(version);
  const sha256 = sourceChecksum(sums, version);
  if (!sha256) throw new Error(`${sourcePath(version)} is not listed in the SHA256SUMS of ${version}`);
  const { source, checksums } = releaseUrls(version);
  return { ...pin, version, channel: channelOf(version), source, sha256, checksums };
}

// The text under one "## " heading of a Markdown document, up to the next heading of any level.
export function extractSection(markdown, heading) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex(l => l.trim() === `## ${heading}`);
  if (start === -1) throw new Error(`No "## ${heading}" section found`);
  let end = lines.findIndex((l, i) => i > start && /^#{1,6} /.test(l));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

export const issueTitle = version => `Move to Firefox ${version}`;

// The issue the watch workflow opens for a new release. steps is the text of the
// "Moving to a new ESR" section of docs/building.md; <version> in it becomes the version.
export function issueBody({ version, previous, date, source, sha256, checksums, steps }) {
  return [
    `Mozilla has released Firefox ${version}${date ? ` (${date})` : ''}. Vitre is pinned to ${previous}.`,
    '',
    `- Version: \`${version}\``,
    `- Source: ${source}`,
    `- SHA-256 of the source: \`${sha256}\``,
    `- Checksum list: ${checksums}`,
    '',
    'Point releases carry security fixes, so move to this one soon.',
    '',
    '## Steps',
    '',
    steps.replaceAll('<version>', version),
    '',
    'This issue was opened by the ESR watch workflow.',
  ].join('\n');
}

export async function fetchText(url, { attempts = 3, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
        err.status = res.status;
        throw err;
      }
      return await res.text();
    } catch (e) {
      // A missing file will not appear by asking again straight away.
      if (attempt >= attempts || e.status === 404) throw e;
      await wait(2000 * attempt);
    }
  }
}
