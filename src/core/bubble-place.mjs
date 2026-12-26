// Where a speech bubble goes: beside what it is about, on the side with room for it, with its tail
// pointing there.

const SIDES = ['right', 'left', 'bottom', 'top'];
const GAP = 20;        // between the two, which the tail bridges
const MARGIN = 16;     // to the window's edge
const CORNER = 26;     // the tail keeps off the bubble's corners

const clamp = (v, least, most) => Math.max(least, Math.min(Math.max(least, most), v));

// How much is left on a side once the bubble is there, below 0 where it does not fit.
const spare = (side, { target: t, size, room }) => ({
  right: room.w - t.x - t.w - size.w,
  left: t.x - size.w,
  bottom: room.h - t.y - t.h - size.h,
  top: t.y - size.h,
})[side] - GAP - MARGIN;

// target: { x, y, w, h }, or null for something about the whole window. size, room: { w, h }. area:
// { x, y, w, h }, the part of the window that it is in the middle of without a target.
// prefer: the side it goes to where it fits, or where no side has room. Gives { x, y, side, tail }, where tail is how far along
// that edge of the bubble the target's middle is; side is null without a target.
export function placeBubble({ target, size, room, prefer = null, area = { x: 0, y: 0, ...room } }) {
  const most = { x: room.w - size.w - MARGIN, y: room.h - size.h - MARGIN };
  if (!target) return { x: clamp(area.x + (area.w - size.w) / 2, MARGIN, most.x), y: clamp(area.y + (area.h - size.h) / 2, MARGIN, most.y), side: null, tail: 0 };
  const space = side => spare(side, { target, size, room });
  const fits = SIDES.filter(side => space(side) >= 0);
  const side = fits.includes(prefer) ? prefer : fits[0] ?? prefer ?? SIDES.reduce((best, s) => (space(s) > space(best) ? s : best));
  const middle = { x: target.x + target.w / 2, y: target.y + target.h / 2 };
  const beside = side === 'left' || side === 'right';
  const x = clamp({ right: target.x + target.w + GAP, left: target.x - size.w - GAP }[side] ?? middle.x - size.w / 2, MARGIN, most.x);
  const y = clamp({ bottom: target.y + target.h + GAP, top: target.y - size.h - GAP }[side] ?? middle.y - size.h / 2, MARGIN, most.y);
  const tail = beside ? clamp(middle.y - y, CORNER, size.h - CORNER) : clamp(middle.x - x, CORNER, size.w - CORNER);
  return { x, y, side, tail };
}
