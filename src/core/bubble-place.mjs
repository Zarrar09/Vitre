// Where a speech bubble goes: beside what it is about, on the side with room for it, with its tail
// pointing there, and off everything else that somebody needs to see (issue #390).

const SIDES = ['right', 'left', 'bottom', 'top'];
const GAP = 20;        // between the two, which the tail bridges
const FURTHER = 56;    // or this much more, to be clear of what lies between
const MARGIN = 16;     // to the window's edge
const CORNER = 26;     // the tail keeps off the bubble's corners
const ROOM = 6;        // around what is kept clear

// What a place costs, in square pixels that are covered.
const COVERS_IT = 40;           // each one of what it is about, against one of anything else
const OTHER_SIDE = 900, ASIDE = 240, AWAY = 400, NOT_MIDDLE = 300;

const clamp = (v, least, most) => Math.max(least, Math.min(Math.max(least, most), v));
const middleOf = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });

function shared(a, b, room = 0) {
  const wide = Math.min(a.x + a.w, b.x + b.w + room) - Math.max(a.x, b.x - room), high = Math.min(a.y + a.h, b.y + b.h + room) - Math.max(a.y, b.y - room);
  return wide > 0 && high > 0 ? wide * high : 0;
}

// The cheapest of some places, the first of them where two are the same.
const cheapest = places => places.reduce((best, place) => (place.cost < best.cost ? place : best));

// Beside the target: on each side in the middle of it, or along one of its ends, or further off.
function besideIt({ target: t, size, most, prefer }) {
  const middle = middleOf(t);
  return SIDES.flatMap((side, i) => [GAP, GAP + FURTHER].flatMap((gap, far) => ['middle', 'start', 'end'].map(along => {
    const across = side === 'left' || side === 'right';
    const lies = (from, long, own) => ({ middle: from + long / 2 - own / 2, start: from + long / 2 - CORNER, end: from + long / 2 - own + CORNER })[along];
    const x = across ? (side === 'right' ? t.x + t.w + gap : t.x - size.w - gap) : lies(t.x, t.w, size.w);
    const y = across ? lies(t.y, t.h, size.h) : side === 'bottom' ? t.y + t.h + gap : t.y - size.h - gap;
    const at = { x: clamp(x, MARGIN, most.x), y: clamp(y, MARGIN, most.y) };
    const tail = across ? clamp(middle.y - at.y, CORNER, size.h - CORNER) : clamp(middle.x - at.x, CORNER, size.w - CORNER);
    const cost = (side === prefer ? 0 : prefer ? OTHER_SIDE + i : i) + (along === 'middle' ? 0 : ASIDE) + far * AWAY + shared({ ...at, ...size }, t) * COVERS_IT;
    return { ...at, side, tail, cost };
  })));
}

// Without a target: in the middle, or where that is taken, off to a side or into a corner.
function inIt({ area, size, most }) {
  const x = { start: MARGIN, middle: area.x + (area.w - size.w) / 2, end: most.x }, y = { start: MARGIN, middle: area.y + (area.h - size.h) / 2, end: most.y };
  return ['middle', 'start', 'end'].flatMap((down, i) => ['middle', 'start', 'end'].map((across, j) => ({
    x: clamp(x[across], MARGIN, most.x), y: clamp(y[down], MARGIN, most.y), side: null, tail: 0, cost: (i ? NOT_MIDDLE + i : 0) + (j ? NOT_MIDDLE + j : 0) })));
}

// target: { x, y, w, h }, or null for something about the whole window. size, room: { w, h }. area:
// { x, y, w, h }, the part of the window that it is in the middle of without a target.
// prefer: the side it goes to where that is as good. keep: the boxes it should not lie on. Gives
// { x, y, side, tail }, where tail is how far along that edge of the bubble the target's middle is;
// side is null without a target.
export function placeBubble({ target, size, room, prefer = null, area = { x: 0, y: 0, ...room }, keep = [] }) {
  const most = { x: room.w - size.w - MARGIN, y: room.h - size.h - MARGIN };
  const places = target ? besideIt({ target, size, most, prefer }) : inIt({ area, size, most });
  for (const place of places) for (const box of keep) place.cost += shared({ ...place, ...size }, box, ROOM);
  const { cost, ...best } = cheapest(places);
  return best;
}

const CLEAR = 14, EDGE = 30;                   // half of a drawn pointer, and all of it
const FAR = [150, 230, 90];
const WAYS = Array.from({ length: 12 }, (_, i) => i * Math.PI / 6);

// Where a drawn pointer sets out from to get to a point without passing over the bubble: from where
// the real one is, if it can. bubble: its box, or null.
export function clearStart(to, { from, bubble, room }) {
  if (!bubble) return from;
  const box = { x: bubble.x - CLEAR, y: bubble.y - CLEAR, w: bubble.w + CLEAR, h: bubble.h + CLEAR };
  const passes = start => Array.from({ length: 25 }, (_, i) => i / 24).some(part => {
    const x = start.x + (to.x - start.x) * part, y = start.y + (to.y - start.y) * part;
    return x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h;
  });
  if (!passes(from)) return from;
  const isIn = ({ x, y }) => x > 4 && y > 4 && x < room.w - EDGE && y < room.h - EDGE;
  const starts = FAR.flatMap(far => WAYS.map(way => ({ x: to.x + Math.cos(way) * far, y: to.y + Math.sin(way) * far }))).filter(isIn);
  return starts.find(start => !passes(start)) ?? from;
}
