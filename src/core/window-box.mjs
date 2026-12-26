// Where floating windows may be, and what they cover: numbers only, for src/ui/floating-window.mjs
// and the host. A box is { x, y, w, h } and the room is { w, h, top, corner }: the browser's window,
// how much of it is taken at the top, and { w, h }, how much more at the top right, where the window's
// own buttons come in.

const EDGE = 8;             // kept free around it
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
// How far to the right a box may go that stays out of the corner, and how high one that ends there.
const beside = ({ w, corner }) => w - (corner?.w ?? 0) - EDGE;
const highest = (room, right) => Math.max(room.top ?? 0, right > beside(room) ? room.corner?.h ?? 0 : 0) + EDGE;

// The box at a size and a place that fit, as near as can be to what was asked for.
export function fitBox({ x, y, w, h }, room, min) {
  const fw = clamp(w, Math.min(min.w, room.w - 2 * EDGE), room.w - 2 * EDGE);
  const fx = clamp(x, EDGE, room.w - fw - EDGE);
  const high = highest(room, fx + fw), most = room.h - high - EDGE;
  const fh = clamp(h, Math.min(min.h, most), most);
  return { x: fx, y: clamp(y, high, room.h - fh - EDGE), w: fw, h: fh };
}

// The box after one of its edges was dragged; the edge across stays where it is.
// edge: of the letters n, e, s and w, as in 'se'.
export function pullBox({ x, y, w, h }, edge, dx, dy, room, min) {
  let left = x, top = y, right = x + w, bottom = y + h;
  if (edge.includes('w')) left = clamp(x + dx, EDGE, right - min.w);
  const past = edge.includes('n') || top >= highest(room, room.w);   // whether it can go under the corner
  if (edge.includes('e')) right = clamp(right + dx, left + min.w, past ? room.w - EDGE : beside(room));
  if (edge.includes('n')) top = clamp(y + dy, highest(room, right), bottom - min.h);
  if (edge.includes('s')) bottom = clamp(bottom + dy, top + min.h, room.h - EDGE);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

// The part two boxes share, or null.
export function meet(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

// Every box, and every part that some of them share: laid over each other they are an odd number
// deep wherever there is a box, so an even-odd shape can leave all of them out.
export const oddly = boxes => boxes.reduce((parts, box) => [...parts, ...parts.map(part => meet(part, box)).filter(Boolean), box], []);
