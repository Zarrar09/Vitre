import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readPin, verifyFile } from '../scripts/engine-lib.mjs';

test('engine pin is an ESR release with a checksum', () => {
  const pin = readPin();
  assert.match(pin.version, /^\d+\.\d+\.\d+esr$/);
  assert.match(pin.sha256, /^[0-9a-f]{64}$/);
  assert.ok(pin.source.includes(pin.version));
  assert.ok(pin.source.startsWith('https://archive.mozilla.org/'));
});

test('verifyFile accepts the right hash and rejects a wrong one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-'));
  const f = join(dir, 'x.txt');
  writeFileSync(f, 'vitre');
  const wrong = '09f1b0bca7da4bf3d1d06cc3d9d4e9c3a5e6ad5e46a1cb3fbb6dfce86f4bd1b4';
  const { createHash } = await import('node:crypto');
  const real = createHash('sha256').update('vitre').digest('hex');
  assert.equal(await verifyFile(f, real), real);
  await assert.rejects(verifyFile(f, wrong), /Checksum mismatch/);
});
