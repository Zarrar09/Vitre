import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from '../scripts/engine-lib.mjs';
import { iconResources } from '../scripts/exe-icon.mjs';
import { icoFile } from '../scripts/render-branding.mjs';

test('an .ico splits into numbered images and a group that lists them', () => {
  const rgba = Buffer.alloc(16 * 16 * 4, 200);
  const png = Buffer.from('\x89PNG big');
  const ico = icoFile([{ size: 16, rgba }, { size: 256, png }]);
  const { images, group } = iconResources(ico);
  assert.deepEqual(images.map(i => i.id), [1, 2]);
  assert.deepEqual(images[1].data, png);
  assert.equal(images[0].data.length, ico.readUInt32LE(6 + 8));
  assert.equal(group.length, 6 + 14 * 2);
  assert.equal(group.readUInt16LE(4), 2);
  // Each group entry is the file entry up to the size, then the image id.
  assert.deepEqual(group.subarray(6, 18), ico.subarray(6, 18));
  assert.equal(group.readUInt16LE(6 + 12), 1);
  assert.equal(group[20], 0, '256 is stored as 0');
  assert.equal(group.readUInt16LE(20 + 12), 2);
});

test('the Vitre installer icon parses', () => {
  const { images } = iconResources(readFileSync(join(ENGINE, 'branding', 'vitre', 'setup.ico')));
  assert.equal(images.length, 4);
});

test('broken .ico files are refused', () => {
  assert.throws(() => iconResources(Buffer.from('not an icon')), /Not an \.ico/);
  const ico = icoFile([{ size: 16, rgba: Buffer.alloc(1024) }]);
  assert.throws(() => iconResources(ico.subarray(0, 40)), /cut off/);
});
