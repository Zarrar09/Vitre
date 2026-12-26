import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from '../scripts/engine-lib.mjs';
import { icoFile, bmpFile, svgInner, placeMark, scene, plan, wordmark } from '../scripts/render-branding.mjs';

const solid = (size, [r, g, b, a]) => Buffer.from(Array.from({ length: size * size }, () => [r, g, b, a]).flat());

test('ico holds bitmaps for small sizes and PNG for 256', () => {
  const png = Buffer.from('\x89PNG fake');
  const ico = icoFile([{ size: 16, rgba: solid(16, [255, 0, 0, 255]) }, { size: 256, png }]);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 2);
  // First entry: 16x16, 32 bits, header 40 + pixels 1024 + mask 64 bytes.
  assert.equal(ico[6], 16);
  assert.equal(ico.readUInt16LE(6 + 6), 32);
  assert.equal(ico.readUInt32LE(6 + 8), 40 + 16 * 16 * 4 + 4 * 16);
  const first = ico.readUInt32LE(6 + 12);
  assert.equal(ico.readInt32LE(first + 8), 32, 'bitmap height is doubled for the mask');
  assert.deepEqual([...ico.subarray(first + 40, first + 44)], [0, 0, 255, 255], 'pixels are BGRA');
  // Second entry: 256 is written as 0 and holds the PNG as is.
  assert.equal(ico[22], 0);
  const second = ico.readUInt32LE(22 + 12);
  assert.deepEqual(ico.subarray(second), png);
  assert.throws(() => icoFile([{ size: 16, rgba: Buffer.alloc(4) }]), /16x16/);
});

test('bmp is 24 bit, bottom up, padded, and blends transparency over white', () => {
  const rgba = Buffer.from([
    0, 0, 255, 255, 0, 0, 0, 0, // top row: blue, transparent
    255, 0, 0, 255, 0, 255, 0, 128, // bottom row: red, half green
  ]);
  const bmp = bmpFile(2, 2, rgba);
  assert.equal(bmp.toString('ascii', 0, 2), 'BM');
  assert.equal(bmp.readUInt16LE(28), 24);
  assert.equal(bmp.length, 54 + 8 * 2, 'rows are padded to 4 bytes');
  assert.deepEqual([...bmp.subarray(54, 60)], [0, 0, 255, 127, 255, 127], 'first stored row is the bottom one');
  assert.deepEqual([...bmp.subarray(62, 68)], [255, 0, 0, 255, 255, 255]);
});

test('the mark nests in a scene without clashing ids', () => {
  const mark = readFileSync(join(ENGINE, 'branding', 'art', 'vitre.svg'), 'utf8');
  assert.ok(!svgInner(mark).includes('<svg'));
  const placed = placeMark(mark, 10, 20, 64, 'p');
  assert.ok(placed.includes('id="p-tile"') && placed.includes('url(#p-tile)') && !placed.includes('url(#tile)'));
  const s = scene(mark, { width: 150, height: 57, x: 99, y: 6, size: 45, background: 'white' });
  assert.ok(s.startsWith('<svg') && s.includes('width="150"') && s.includes('fill="#ffffff"'));
  assert.ok(wordmark().includes('>Vitre<'));
});

test('the plan covers every Windows branding file once', () => {
  const files = plan('<svg/>', '<svg/>').map(p => p.file);
  assert.equal(new Set(files).size, files.length);
  for (const f of ['firefox.ico', 'setup.ico', 'msix/Assets/LargeTile.scale-200.png', 'default16.png', 'default256.png', 'wizWatermark.bmp', 'wizHeader.bmp', 'pbmode.ico', 'VisualElements_150.png', 'content/about-logo.png', 'content/about-wordmark.svg']) {
    assert.ok(files.includes(f), f);
  }
});

test('icons up to 32 pixels come from the simpler drawing', () => {
  const items = plan('big', 'private', 'small');
  const svg = file => items.find(p => p.file === file).svg;
  assert.deepEqual(['default16.png', 'default32.png', 'default48.png', 'default256.png'].map(svg), ['small', 'small', 'big', 'big']);
  assert.deepEqual([16, 32, 48, 256].map(svg('setup.ico')), ['small', 'small', 'big', 'big']);
  assert.equal(svg('pbmode.ico')(256), 'private');
});

test('the program has one drawing at every size, so pinning it does not change its picture', () => {
  for (const { svg, sizes } of plan('big', 'private', 'small').filter(p => ['firefox.ico', 'firefox64.ico'].includes(p.file))) {
    assert.deepEqual(sizes.map(svg), sizes.map(() => 'small'));
  }
});
