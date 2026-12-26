import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pictureSize } from '../src/core/picture-size.mjs';

const bytes = (...parts) => new Uint8Array(parts.flatMap(p => (typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p)));
const read = name => new Uint8Array(readFileSync(new URL(`../docs/images/${name}`, import.meta.url)));

test('the size of a JPEG, also of one that a camera wrote lying on its side', () => {
  const plain = read('library.jpg'), size = pictureSize(plain);
  assert.ok(size.width > size.height && size.width > 400, JSON.stringify(size));
  for (const [order, small] of [['MM', false], ['II', true]]) {
    const two = n => (small ? [n & 255, n >> 8] : [n >> 8, n & 255]), four = n => (small ? [...two(n), 0, 0] : [0, 0, ...two(n)]);
    const exif = turned => bytes('Exif', [0, 0], order, two(42), four(8), two(1), two(0x0112), two(3), four(1), two(turned), [0, 0], four(0));
    const with_ = turned => { const part = exif(turned); return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, part.length + 2, ...part, ...plain.slice(2)]); };
    assert.deepEqual(pictureSize(with_(6)), { width: size.height, height: size.width }, order);
    assert.deepEqual(pictureSize(with_(3)), size, 'upside down is as wide');
  }
});

test('the size of a PNG, a GIF, a BMP and each kind of WebP', () => {
  assert.deepEqual(pictureSize(bytes([0x89], 'PNG', [13, 10, 26, 10, 0, 0, 0, 13], 'IHDR', [0, 0, 1, 44, 0, 0, 0, 200])), { width: 300, height: 200 });
  assert.deepEqual(pictureSize(bytes('GIF89a', [44, 1, 200, 0])), { width: 300, height: 200 });
  assert.deepEqual(pictureSize(bytes('BM', Array(16).fill(0), [44, 1, 0, 0], [0x38, 0xff, 0xff, 0xff])), { width: 300, height: 200 });
  assert.deepEqual(pictureSize(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', Array(8).fill(0), [43, 1, 0, 199, 0, 0])), { width: 300, height: 200 });
  assert.deepEqual(pictureSize(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', Array(10).fill(0), [44, 1, 200, 0])), { width: 300, height: 200 });
  const packed = 299 | (199 << 14);
  assert.deepEqual(pictureSize(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L', [0, 0, 0, 0, 0x2f], [packed & 255, (packed >> 8) & 255, (packed >> 16) & 255, packed >>> 24])), { width: 300, height: 200 });
});

test('no size for what is no picture, or ends too soon', () => {
  assert.equal(pictureSize(bytes('hello, this is only text')), null);
  assert.equal(pictureSize(read('library.jpg').slice(0, 40)), null);
  assert.equal(pictureSize(new Uint8Array(0)), null);
});
