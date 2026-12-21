// How the cursor may look (issue #168). Pure: names, sizes, and the file Windows reads a cursor
// from. What each look draws is in src/ui/cursor-looks.mjs.

export const CURSOR_NAMES = { system: 'System', black: 'Black', white: 'White', glass: 'Glass', dot: 'Dot', pixel: 'Pixel' };

// The side of a cursor's square, in CSS pixels. Windows' own is 32.
export const CURSOR_SIZES = { normal: 32, large: 48, larger: 64 };

// The sizes drawn into each file, in screen pixels: every size above at the usual scales of a
// screen. Windows takes the nearest and scales it for the rest.
export const CURSOR_PIXELS = [32, 40, 48, 56, 60, 64, 72, 80, 96, 128];

const HEADER = 6, ENTRY = 16, BITMAP = 40;
const maskRow = size => Math.ceil(size / 32) * 4;
const imageBytes = size => BITMAP + size * size * 4 + maskRow(size) * size;

// A .cur file. images: [{ size, data, hot: [x, y] }], data being the pixels of a square as a
// canvas gives them (RGBA from the top left) and hot the pixel that points.
export function encodeCursor(images) {
  const start = HEADER + ENTRY * images.length;
  const bytes = new Uint8Array(images.reduce((n, { size }) => n + imageBytes(size), start));
  const view = new DataView(bytes.buffer);
  view.setUint16(2, 2, true);                       // a cursor, not an icon
  view.setUint16(4, images.length, true);
  let at = start;
  images.forEach(({ size, data, hot }, i) => {
    const entry = HEADER + ENTRY * i;
    bytes[entry] = bytes[entry + 1] = size;         // 0 would mean 256
    view.setUint16(entry + 4, hot[0], true);
    view.setUint16(entry + 6, hot[1], true);
    view.setUint32(entry + 8, imageBytes(size), true);
    view.setUint32(entry + 12, at, true);
    writeBitmap(bytes, view, at, size, data);
    at += imageBytes(size);
  });
  return bytes;
}

// A 32 bit bitmap from the bottom row up, then one bit a pixel for what is clear.
function writeBitmap(bytes, view, at, size, data) {
  view.setUint32(at, BITMAP, true);
  view.setInt32(at + 4, size, true);
  view.setInt32(at + 8, size * 2, true);            // the colours and the mask together
  view.setUint16(at + 12, 1, true);
  view.setUint16(at + 14, 32, true);
  const colours = at + BITMAP, mask = colours + size * size * 4;
  for (let y = 0; y < size; y++) {
    const row = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4, to = colours + (row * size + x) * 4;
      bytes[to] = data[from + 2];
      bytes[to + 1] = data[from + 1];
      bytes[to + 2] = data[from];
      bytes[to + 3] = data[from + 3];
      if (!data[from + 3]) bytes[mask + row * maskRow(size) + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
}
