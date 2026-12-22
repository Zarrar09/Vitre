// Reads DER, the form in which Firefox keeps its keys and what they lock (firefox-logins.mjs).

const HAS_PARTS = 0x20;

// The value bytes start with: { tag, value, all, parts }. value: its own bytes. all: these with
// the tag and the length before them. parts: the values in it, for one that is made of others.
export function readDer(bytes) {
  const [tag, first] = bytes;
  let start = 2, length = first;
  if (first >= 0x80) {
    const size = first & 0x7f;
    if (!size || size > 4) throw new Error('DER: a length that is not readable');
    start += size;
    length = bytes.subarray(2, start).reduce((n, byte) => n * 256 + byte, 0);
  }
  const end = start + length;
  if (!(end <= bytes.length)) throw new Error('DER: cut off');   // so is a length that is not there
  const value = bytes.subarray(start, end);
  return { tag, value, all: bytes.subarray(0, end), parts: tag & HAS_PARTS ? partsOf(value) : null };
}

function partsOf(bytes) {
  const parts = [];
  for (let at = 0; at < bytes.length;) {
    const part = readDer(bytes.subarray(at));
    parts.push(part);
    at += part.all.length;
  }
  return parts;
}

export const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
export const numberOf = ({ value }) => value.reduce((n, byte) => n * 256 + byte, 0);
