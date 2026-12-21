// Turns a site's icon into a symbol in one tone (issue #135), worked out from its pixels, so it
// can be drawn in any colour on clear glass.
//
// An icon that fills its square is a plate with a mark on it: the plate goes and the mark stays,
// by how far each pixel is from the plate's colour. Any other icon is its own shape: that stays
// solid, and what is inside it in a clearly lighter or darker tone is cut out of it, as the
// triangle is from a play button.

const PLATE = 0.86;        // covering this much of the square makes an icon a plate
const EDGE = 0.12;         // how far in from the edge the plate's colour is looked for
const PLAIN = 0.1;         // less contrast than this and there is no mark to find
const SEEN = 64;           // of 255: where the symbol is taken to start, for its box
const ONE_TONE = 0.92;     // this much of an icon in white, or in black, and it is lost on its like
const WHITE = 0.84, BLACK = 0.16;

const bright = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// The most common colour among the opaque pixels that pass, as [r, g, b], or null.
function commonest(data, size, pass) {
  const bins = new Map();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    if (data[i + 3] < 128 || !pass(x, y)) continue;
    const key = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | data[i + 2] >> 5;
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0]++; bin[1] += data[i]; bin[2] += data[i + 1]; bin[3] += data[i + 2];
    bins.set(key, bin);
  }
  let top = null;
  for (const bin of bins.values()) if (!top || bin[0] > top[0]) top = bin;
  return top && [top[1] / top[0], top[2] / top[0], top[3] / top[0]];
}

// Whether an icon in its own colours is nearly all white ('light') or all black ('dark'), and so
// cannot be seen on a tile of the same tone; null for any other.
function toneOf(data, covered) {
  let light = 0, dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    const tone = bright(data[i], data[i + 1], data[i + 2]);
    if (tone > WHITE) light += data[i + 3] / 255; else if (tone < BLACK) dark += data[i + 3] / 255;
  }
  return light > covered * ONE_TONE ? 'light' : dark > covered * ONE_TONE ? 'dark' : null;
}

// data: size by size pixels, as a canvas gives them. Returns { alpha, box, tone }, where alpha says
// how strongly each pixel is drawn, box is the square the symbol fills and tone is as above, or
// null for an empty icon.
export function iconGlyph(data, size) {
  let covered = 0;
  for (let i = 3; i < data.length; i += 4) covered += data[i] / 255;
  if (covered < 1) return null;
  const alpha = new Uint8ClampedArray(size * size);
  const plate = covered / alpha.length > PLATE && commonest(data, size, (x, y) =>
    Math.min(x, y, size - 1 - x, size - 1 - y) < size * EDGE);
  let most = 0;
  const far = new Float32Array(plate ? alpha.length : 0);
  if (plate) for (let i = 0; i < far.length; i++) {
    far[i] = data[i * 4 + 3] / 255 * Math.hypot(data[i * 4] - plate[0], data[i * 4 + 1] - plate[1], data[i * 4 + 2] - plate[2]) / 441;
    if (far[i] > most) most = far[i];
  }
  if (plate && most > PLAIN) {
    for (let i = 0; i < alpha.length; i++) alpha[i] = Math.min(1, far[i] / most * 1.15) * 255;
  } else {
    const body = bright(...(commonest(data, size, () => true) ?? [0, 0, 0]));
    for (let i = 0; i < alpha.length; i++) {
      const off = Math.abs(bright(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) - body);
      alpha[i] = data[i * 4 + 3] * Math.max(0.12, 1 - 1.3 * Math.max(0, off - 0.12));
    }
  }
  return { alpha, box: boxOf(alpha, size), tone: toneOf(data, covered) };
}

function boxOf(alpha, size) {
  let left = size, top = size, right = -1, bottom = -1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (alpha[y * size + x] < SEEN) continue;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < 0) return { x: 0, y: 0, size };
  const side = Math.max(right - left, bottom - top) + 1;
  return { x: (left + right + 1 - side) / 2, y: (top + bottom + 1 - side) / 2, size: side };
}
