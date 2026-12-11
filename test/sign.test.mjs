import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { findSigntool, signingConfig, signArgs, binariesToSign, DEFAULT_TIMESTAMP } from '../scripts/sign.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'vitre-sign-'));
const touch = (dir, rel) => { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), 'x'); return join(dir, rel); };
const find = () => 'C:/sdk/signtool.exe';

test('nothing is signed without a certificate', () => {
  assert.equal(signingConfig({}, { find }), null);
  assert.equal(signingConfig({ VITRE_SIGN_PASSWORD: 'x' }, { find }), null);
});

test('a .pfx or a store thumbprint selects the key', () => {
  const dir = tmp();
  const pfx = touch(dir, 'cert.pfx');
  const a = signingConfig({ VITRE_SIGN_PFX: pfx, VITRE_SIGN_PASSWORD: 'pw' }, { find });
  assert.deepEqual(a, { signtool: 'C:/sdk/signtool.exe', key: ['/f', pfx, '/p', 'pw'], timestamp: DEFAULT_TIMESTAMP });
  const thumb = 'AB'.repeat(20);
  const b = signingConfig({ VITRE_SIGN_THUMBPRINT: `${thumb.slice(0, 20)} ${thumb.slice(20)}`, VITRE_SIGN_TIMESTAMP: 'none', VITRE_SIGNTOOL: 'D:/st.exe' }, { find });
  assert.deepEqual(b, { signtool: 'D:/st.exe', key: ['/sha1', thumb], timestamp: null });
});

test('a bad signing setup fails before anything is built', () => {
  const pfx = touch(tmp(), 'c.pfx');
  assert.throws(() => signingConfig({ VITRE_SIGN_PFX: pfx, VITRE_SIGN_THUMBPRINT: 'a'.repeat(40) }, { find }), /not both/);
  assert.throws(() => signingConfig({ VITRE_SIGN_THUMBPRINT: 'xyz' }, { find }), /40 hexadecimal/);
  assert.throws(() => signingConfig({ VITRE_SIGN_PFX: 'C:/missing.pfx' }, { find }), /missing file/);
  assert.throws(() => signingConfig({ VITRE_SIGN_PFX: pfx }, { find: () => null }), /signtool.exe not found/);
});

test('signtool gets SHA-256, the timestamp and the product name', () => {
  const args = signArgs({ key: ['/sha1', 'ab'], timestamp: 'http://ts' }, ['a.exe', 'b.dll']);
  assert.deepEqual(args, ['sign', '/fd', 'sha256', '/tr', 'http://ts', '/td', 'sha256', '/sha1', 'ab', '/d', 'Vitre', '/du', 'https://github.com/Zarrar09/Vitre', 'a.exe', 'b.dll']);
  assert.ok(!signArgs({ key: [], timestamp: null }, ['a.exe']).includes('/tr'));
});

test('the newest SDK signtool is found', () => {
  const kits = tmp();
  touch(kits, '10.0.19041.0/x64/signtool.exe');
  const newest = touch(kits, '10.0.26100.0/x64/signtool.exe');
  touch(kits, '10.0.99999.0/arm64/signtool.exe');
  mkdirSync(join(kits, 'notaversion'));
  assert.equal(findSigntool(kits), newest);
  assert.equal(findSigntool(join(kits, 'missing')), null);
});

test('everything without a trusted signature is signed, Microsoft files are not', () => {
  const dir = tmp();
  const ours = touch(dir, 'vitre.exe');
  const lib = touch(dir, 'gmp-clearkey/0.1/clearkey.dll');
  const ms = touch(dir, 'vcruntime140.dll');
  const test = touch(dir, 'xul.dll');
  touch(dir, 'application.ini');
  const status = files => {
    assert.equal(files.length, 4, 'only programs and libraries are looked at');
    return { [ours]: 'NotSigned', [lib]: 'NotSigned', [ms]: 'Valid', [test]: 'UnknownError' };
  };
  assert.deepEqual(binariesToSign(dir, status).sort(), [lib, ours, test].sort());
});
