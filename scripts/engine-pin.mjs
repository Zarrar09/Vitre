// Pins engine/firefox.json to a Firefox ESR version, taking the checksum of its source from
// the release's SHA256SUMS on archive.mozilla.org.
//
//   npm run engine:pin -- 153.10.0esr
//
// Then run npm run engine:fetch to download the new source and npm run engine:import.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE, readPin } from './engine-lib.mjs';
import { buildPin, fetchText, isEsrVersion, releaseUrls } from './esr-lib.mjs';

const version = process.argv[2];
if (!isEsrVersion(version)) {
  console.error('Usage: npm run engine:pin -- <version>, for example 153.10.0esr');
  process.exit(2);
}

const pin = readPin();
const { checksums } = releaseUrls(version);
console.log(`Reading ${checksums}`);
let sums;
try {
  sums = await fetchText(checksums);
} catch (e) {
  console.error(e.status === 404 ? `Firefox ${version} is not on archive.mozilla.org (${checksums} returned 404)` : e.message);
  process.exit(1);
}

const next = buildPin(pin, version, sums);
writeFileSync(join(ENGINE, 'firefox.json'), JSON.stringify(next, null, 2) + '\n');
console.log(`engine/firefox.json: ${pin.version} -> ${next.version}`);
console.log(`  sha256 ${next.sha256}`);
if (next.channel !== pin.channel) console.log(`  channel ${pin.channel} -> ${next.channel}: this is a new ESR branch, expect patches and anchors to need work`);
console.log('Next: npm run engine:fetch, then npm run engine:import');
