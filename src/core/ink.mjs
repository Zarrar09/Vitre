// What is on a page of the pad (issue #112), without any drawing. Pure: nothing here changes
// what it is given, so a page's past is only a list of what it held before.
//
// A page holds items, the first at the back:
//   { kind: 'stroke', pen, colour, size, points }   points: x, y and the width there (1 is `size`)
//                                                   one after the other in one array
//   { kind: 'text', colour, x, y, w, h, text }
//   { kind: 'picture', src, x, y, w, h }
// Positions count from the top left of the sheet, which is SHEET wide and high whatever size it
// is shown at.

export const SHEET = { w: 800, h: 1040 };

const NEAR = 0.7;           // points closer than this to the last add nothing
const FOLLOW = 0.62;        // how much of the way to the pointer the ink goes with each point
const EASE = 0.28;          // and its width, to the one the pressure or the speed asks for
const CUT = 1.5;            // the length of the pieces a stroke is cut in beside the eraser

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// A pen that thins and swells asks for a width by its pressure, or, from a mouse, by its speed.
const widthAt = (pressure, speed) => (pressure === null ? clamp(1.22 - speed * 0.24, 0.6, 1.15) : 0.35 + pressure * 1.3);

// Takes the pointer's way as it comes and makes a stroke's points of it: smoother than the hand
// was, and few enough. swells: whether the pen has a width of its own at each point.
export class Nib {
  points = [];
  #swells; #last = null; #width = 0.7;

  constructor({ swells }) { this.#swells = swells; }

  get count() { return this.points.length / 3; }

  // time in ms; pressure 0 to 1, or null when the device has none. Returns whether it added one.
  add(x, y, { time, pressure = null }) {
    const last = this.#last;
    if (!last) { this.#push(x, y, this.#swells ? this.#width : 1, time); return true; }
    const nx = lerp(last.x, x, FOLLOW), ny = lerp(last.y, y, FOLLOW), far = Math.hypot(nx - last.x, ny - last.y);
    if (far < NEAR) return false;
    if (this.#swells) this.#width = lerp(this.#width, widthAt(pressure, far / Math.max(1, time - last.time)), EASE);
    this.#push(nx, ny, this.#swells ? this.#width : 1, time);
    return true;
  }

  // The stroke ends where the pointer left, which the smoothing had not reached.
  end(x, y) {
    const { x: lx, y: ly } = this.#last;
    if (Math.hypot(x - lx, y - ly) >= NEAR) this.points.push(x, y, this.points.at(-1));
    return this.points;
  }

  #push(x, y, w, time) {
    this.points.push(x, y, w);
    this.#last = { x, y, time };
  }
}

// ---- Where things are

const known = new WeakMap();

// The box around a stroke's points from one place in the list to another, with the ink on them.
function around(points, from, to, size) {
  const box = { x: Infinity, y: Infinity, r: -Infinity, b: -Infinity };
  for (let i = Math.max(0, from); i <= Math.min(to, points.length - 3); i += 3) {
    const half = (size * points[i + 2]) / 2 + 1;
    box.x = Math.min(box.x, points[i] - half); box.r = Math.max(box.r, points[i] + half);
    box.y = Math.min(box.y, points[i + 1] - half); box.b = Math.max(box.b, points[i + 1] + half);
  }
  return box;
}

// { x, y, r, b } around an item, its ink included.
export function boundsOf(item) {
  let box = known.get(item);
  if (box) return box;
  if (item.kind === 'stroke') box = around(item.points, 0, item.points.length - 3, item.size);
  else box = { x: item.x, y: item.y, r: item.x + item.w, b: item.y + item.h };
  known.set(item, box);
  return box;
}

export const union = (a, b) => (!a ? b : !b ? a : { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) });
export const meets = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
export const boundsOfAll = items => items.reduce((box, item) => union(box, boundsOf(item)), null);

// The part of the sheet that has to be drawn again when one list of items takes another's place.
export function changedPart(before, after) {
  const old = new Set(before), fresh = new Set(after);
  return union(boundsOfAll(before.filter(i => !fresh.has(i))), boundsOfAll(after.filter(i => !old.has(i))));
}

function distance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
  const t = length ? clamp(((px - ax) * dx + (py - ay) * dy) / length, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// ---- Rubbing out

// The eraser, `r` round, went straight from one place to another: strokes lose what it touched
// and fall in pieces. Returns { items, part }, the part of the sheet that looks different now, or
// null when it touched nothing.
export function erase(items, from, to, r) {
  const way = { x: Math.min(from.x, to.x) - r, y: Math.min(from.y, to.y) - r, r: Math.max(from.x, to.x) + r, b: Math.max(from.y, to.y) + r };
  let part = null;
  const left = items.flatMap(item => {
    if (item.kind !== 'stroke' || !meets(boundsOf(item), way)) return [item];
    const after = cut(item, (x, y) => distance(x, y, from.x, from.y, to.x, to.y) < r, way);
    if (!after) return [item];
    part = union(part, after.part);
    return after.runs.map(points => ({ ...item, points }));
  });
  return part && { items: left, part };
}

// The runs of a stroke's points that are not gone, and the part of the stroke that was looked
// at; null when all of it stays. Beside the eraser the stroke is cut finely, so that it ends
// where the eraser went and not at its next point, which can be far on.
function cut({ points, size }, gone, way) {
  const runs = [];
  let run = [], any = false, part = null;
  const take = (x, y, w) => {
    if (!gone(x, y)) { run.push(x, y, w); return; }
    any = true;
    if (run.length) { runs.push(run); run = []; }
  };
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i], y = points[i + 1], w = points[i + 2];
    if (i) {
      const px = points[i - 3], py = points[i - 2], pw = points[i - 1];
      const near = meets({ x: Math.min(x, px) - 1, y: Math.min(y, py) - 1, r: Math.max(x, px) + 1, b: Math.max(y, py) + 1 }, way);
      const pieces = near ? Math.ceil(Math.hypot(x - px, y - py) / CUT) : 1;
      // A curve is drawn from the points on both sides of it, so those next to it count too.
      if (near) part = union(part, around(points, i - 6, i + 3, size));
      for (let n = 1; n < pieces; n++) take(lerp(px, x, n / pieces), lerp(py, y, n / pieces), lerp(pw, w, n / pieces));
    }
    take(x, y, w);
  }
  if (!any) return null;
  if (run.length) runs.push(run);
  return { runs: runs.filter(r => r.length > 3), part: part ?? around(points, 0, 0, size) };   // a single point left over is a speck
}

// ---- Choosing, moving and sizing

function inside(x, y, loop) {
  let is = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) is = !is;
  }
  return is;
}

// The items a loop, [[x, y], ...], goes around: at least half of a stroke, the middle of the rest.
export function itemsIn(items, loop) {
  return items.filter(item => {
    if (item.kind !== 'stroke') { const b = boundsOf(item); return inside((b.x + b.r) / 2, (b.y + b.b) / 2, loop); }
    let hits = 0;
    for (let i = 0; i < item.points.length; i += 3) if (inside(item.points[i], item.points[i + 1], loop)) hits++;
    return hits * 6 >= item.points.length;
  });
}

// The front item at a place, or null.
export function itemAt(items, x, y, reach = 6) {
  return items.findLast(item => {
    const b = boundsOf(item);
    if (x < b.x - reach || x > b.r + reach || y < b.y - reach || y > b.b + reach) return false;
    if (item.kind !== 'stroke') return true;
    const { points, size } = item, near = reach + size / 2;
    for (let i = 0; i < points.length; i += 3) {
      const j = Math.max(0, i - 3);
      if (distance(x, y, points[j], points[j + 1], points[i], points[i + 1]) < near) return true;
    }
    return false;
  }) ?? null;
}

// An item moved, and grown or shrunk by `k` from a place that stays.
export function moved(item, dx, dy, k = 1, from = { x: 0, y: 0 }) {
  const x = v => from.x + (v - from.x) * k + dx, y = v => from.y + (v - from.y) * k + dy;
  if (item.kind === 'stroke') return { ...item, size: item.size * k, points: item.points.map((v, i) => (i % 3 === 0 ? x(v) : i % 3 === 1 ? y(v) : v)) };
  if (item.kind === 'text') return { ...item, x: x(item.x), y: y(item.y) };   // words keep their size
  return { ...item, x: x(item.x), y: y(item.y), w: item.w * k, h: item.h * k };
}

// ---- Keeping

// A stroke's points as whole numbers, each the step from the one before: a fifth of the text.
export function pack(item) {
  if (item.kind !== 'stroke') return item;
  const { points, ...rest } = item, last = [0, 0, 0];
  return { ...rest, ink: points.map((v, i) => { const n = Math.round(v * (i % 3 === 2 ? 100 : 10)), step = n - last[i % 3]; last[i % 3] = n; return step; }) };
}

export function unpack(item) {
  if (item.kind !== 'stroke') return item;
  const { ink, ...rest } = item, last = [0, 0, 0];
  return { ...rest, points: ink.map((step, i) => (last[i % 3] += step) / (i % 3 === 2 ? 100 : 10)) };
}
