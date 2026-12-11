// Looks for newer releases on the pinned Firefox ESR branch, using Mozilla's release data.
//
//   npm run engine:check               print what is new
//   npm run engine:check -- --json     the same as JSON, with an issue title and body per release
//
// A newer point release is reported with the SHA-256 of its source, read from its
// SHA256SUMS. A release that Mozilla lists before the files are on archive.mozilla.org gets a
// null checksum and is picked up on a later run. A newer ESR branch is only reported.
// The exit code is 0 whether or not something is new; it is non-zero when Mozilla's data
// cannot be read.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, readPin } from './engine-lib.mjs';
import {
  RELEASES_URL, VERSIONS_URL, fetchText, findUpdates, releaseUrls, sourceChecksum, extractSection, issueTitle, issueBody,
} from './esr-lib.mjs';

const json = process.argv.includes('--json');
const pin = readPin();

const [releases, versions] = await Promise.all([
  fetchText(RELEASES_URL).then(JSON.parse),
  fetchText(VERSIONS_URL).then(JSON.parse),
]);
const found = findUpdates(pin, releases, versions);
const steps = extractSection(readFileSync(join(ROOT, 'docs', 'building.md'), 'utf8'), 'Moving to a new ESR');

const newer = [];
for (const { version, date } of found.newer) {
  const urls = releaseUrls(version);
  let sha256 = null, note = null;
  try {
    sha256 = sourceChecksum(await fetchText(urls.checksums), version);
    if (!sha256) note = 'the source is not in SHA256SUMS';
  } catch (e) {
    note = e.status === 404 ? 'not on archive.mozilla.org yet' : e.message;
  }
  const entry = { version, date, ...urls, sha256, note };
  if (sha256) {
    entry.title = issueTitle(version);
    entry.body = issueBody({ ...entry, previous: pin.version, steps });
  }
  newer.push(entry);
}

if (json) {
  console.log(JSON.stringify({ current: found.current, channel: found.channel, newer, newerBranches: found.newerBranches }, null, 2));
} else {
  console.log(`Pinned: ${found.current} (${found.channel})`);
  if (!newer.length) console.log(`Up to date. ${found.current} is the latest on ${found.channel}.`);
  for (const n of newer) {
    console.log(`Newer: ${n.version}${n.date ? ` (${n.date})` : ''}`);
    console.log(n.sha256 ? `  sha256 ${n.sha256}` : `  no checksum yet: ${n.note}`);
  }
  for (const b of found.newerBranches) {
    console.log(`Information: ESR branch ${b.channel} exists, latest ${b.latest}. Moving to a new branch is a bigger change than a point release.`);
  }
  if (newer.length) console.log(`\nTo move: npm run engine:pin -- ${newer[newer.length - 1].version}`);
}
