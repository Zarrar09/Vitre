// How large a picture is, read from the first bytes of its file without decoding it (issue #363):
// whoever decodes it has to be told what size to make it. Knows PNG, JPEG, GIF, WebP and BMP. Pure.

// bytes: a Uint8Array with the start of the file. Returns { width, height } as it is shown, or null.
export function pictureSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at, length) => String.fromCharCode(...bytes.subarray(at, at + length));
  try {
    const size = text(1, 3) === 'PNG' ? { width: view.getUint32(16), height: view.getUint32(20) }
      : text(0, 3) === 'GIF' ? { width: view.getUint16(6, true), height: view.getUint16(8, true) }
      : text(0, 2) === 'BM' ? { width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) }
      : text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP' ? webpSize(view, text(12, 4))
      : view.getUint16(0) === 0xffd8 ? jpegSize(view, text) : null;
    return size?.width > 0 && size.height > 0 ? size : null;
  } catch { return null; }   // it ends before it says
}

function webpSize(view, chunk) {
  if (chunk === 'VP8X') return { width: 1 + uint24(view, 24), height: 1 + uint24(view, 27) };
  if (chunk === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  if (chunk !== 'VP8L') return null;
  const bits = view.getUint32(21, true);
  return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
}

const uint24 = (view, at) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);

// A JPEG is a row of parts, each with its length. One of them has the size, and an earlier one may
// say that the camera was held upright.
function jpegSize(view, text) {
  let upright = false;
  for (let at = 2; ;) {
    const mark = view.getUint8(at + 1), length = view.getUint16(at + 2);
    if (view.getUint8(at) !== 0xff) return null;
    if (mark === 0xe1 && text(at + 4, 4) === 'Exif') upright = isUpright(view, at + 10, at + 2 + length);
    const isSize = mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark);
    if (isSize) {
      const height = view.getUint16(at + 5), width = view.getUint16(at + 7);
      return upright ? { width: height, height: width } : { width, height };
    }
    at += 2 + length;
  }
}

const ORIENTATION = 0x0112;

// Whether what a camera wrote says that the picture lies on its side.
function isUpright(view, start, end) {
  const small = view.getUint16(start) === 0x4949, first = start + view.getUint32(start + 4, small);
  for (let i = 0, count = view.getUint16(first, small); i < count; i++) {
    const at = first + 2 + i * 12;
    if (at + 12 > end) return false;
    if (view.getUint16(at, small) === ORIENTATION) return view.getUint16(at + 8, small) >= 5;
  }
  return false;
}
