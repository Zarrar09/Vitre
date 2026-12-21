import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iconGlyph } from '../src/core/icon-glyph.mjs';

const N = 32;
const CLEAR = [0, 0, 0, 0];
const draw = at => Uint8ClampedArray.from(Array.from({ length: N * N }, (_, i) => at(i % N, Math.floor(i / N))).flat());
const inBox = (x, y, from, to) => x >= from && x < to && y >= from && y < to;
const at = (g, x, y) => g.alpha[y * N + x];

test('a mark on a full plate: the plate goes and the mark stays', () => {
  for (const [plate, mark] of [[[255, 102, 0, 255], [255, 255, 255, 255]], [[255, 255, 255, 255], [20, 20, 20, 255]], [[0, 0, 0, 255], [255, 255, 255, 255]]]) {
    const g = iconGlyph(draw((x, y) => (inBox(x, y, 12, 20) ? mark : plate)), N);
    assert.equal(at(g, 2, 2), 0);
    assert.equal(at(g, 16, 16), 255);
    assert.deepEqual(g.box, { x: 12, y: 12, size: 8 }, 'and its box is only the mark');
  }
});

test('a shape of its own stays solid, whatever its colour', () => {
  for (const color of [[10, 10, 10, 255], [250, 250, 250, 255], [230, 20, 40, 255]]) {
    const g = iconGlyph(draw((x, y) => (inBox(x, y, 8, 24) ? color : CLEAR)), N);
    assert.equal(at(g, 16, 16), 255);
    assert.equal(at(g, 2, 2), 0);
  }
});

test('a lighter part inside a shape is cut out of it, and close tones are not', () => {
  const play = iconGlyph(draw((x, y) => (inBox(x, y, 13, 19) ? [255, 255, 255, 255] : inBox(x, y, 6, 26) ? [255, 0, 51, 255] : CLEAR)), N);
  assert.equal(at(play, 8, 8), 255);
  assert.ok(at(play, 16, 16) < 80, 'the triangle on the red can be told apart');
  const letter = iconGlyph(draw((x, y) => (!inBox(x, y, 6, 26) ? CLEAR : y < 16 ? [66, 133, 244, 255] : [52, 168, 83, 255])), N);
  assert.ok(at(letter, 10, 10) > 200 && at(letter, 10, 22) > 200, 'a logo in several colours stays whole');
});

test('an icon that is all white or all black says so, and one with a colour or a mark does not', () => {
  const shape = color => iconGlyph(draw((x, y) => (inBox(x, y, 6, 26) ? color : CLEAR)), N).tone;
  assert.equal(shape([255, 255, 255, 255]), 'light');
  assert.equal(shape([24, 23, 23, 255]), 'dark');
  assert.equal(shape([255, 102, 0, 255]), null);
  const marked = (plate, mark) => iconGlyph(draw((x, y) => (inBox(x, y, 9, 23) ? mark : plate)), N).tone;
  assert.equal(marked([255, 255, 255, 255], [20, 20, 20, 255]), null, 'a black mark on white can be seen on either');
  assert.equal(marked([255, 255, 255, 255], [250, 250, 250, 255]), 'light');
});

test('a plain square stays a square, and an empty icon has no symbol', () => {
  const g = iconGlyph(draw(() => [200, 30, 40, 255]), N);
  assert.equal(at(g, 16, 16), 255);
  assert.deepEqual(g.box, { x: 0, y: 0, size: N });
  assert.equal(iconGlyph(draw(() => CLEAR), N), null);
});
