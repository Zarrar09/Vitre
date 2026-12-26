// The moves that the tour's drawn pointer shows (src/ui/tour/pointer.mjs), over and over. A
// gesture has { ms, at(part, { target, from }) }: how long one round takes, and where the pointer is
// after a part of it, 0 to 1. target is the box it is about and from a point to come from. at gives
// { x, y, down, seen }, where down is whether it presses and seen how clearly it shows, 0 to 1. One
// that inks leaves a line where it goes with the button down. acts is the part at which the move has
// done it, which is when the tour does it for someone who asked to be shown.

const ease = p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
const within = (part, start, end) => Math.max(0, Math.min(1, (part - start) / (end - start)));
const between = (a, b, part) => ({ x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part });
const middleOf = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
// In at the start and out at the end.
const seen = part => Math.min(within(part, 0, 0.1), 1 - within(part, 0.9, 1));

const goTo = (part, from, to, by) => between(from, to, ease(within(part, 0.06, by)));

export const GESTURES = {
  // Goes there and stays.
  point: { ms: 3200, acts: 0.44, at: (part, { target, from }) => ({ ...goTo(part, from, middleOf(target), 0.42), down: false, seen: seen(part) }) },

  press: { ms: 3200, acts: 0.6, at: (part, { target, from }) => ({ ...goTo(part, from, middleOf(target), 0.42), down: part > 0.52 && part < 0.62, seen: seen(part) }) },

  // Against the edge of the window that the target lies at, and a little more.
  push: { ms: 3300, acts: 0.54, at(part, { target, from }) {
    const { y } = middleOf(target), left = target.x <= 0, edge = left ? target.x + 2 : target.x + target.w - 2;
    const { x } = goTo(part, from, { x: edge, y }, 0.5);
    const again = Math.sin(within(part, 0.5, 0.9) * Math.PI * 4) ** 2 * 9;
    return { x: x + (left ? again : -again), y: from.y + (y - from.y) * ease(within(part, 0.06, 0.4)), down: false, seen: seen(part) };
  } },

  // Back and forth over it.
  stroke: { ms: 3400, acts: 0.86, at(part, { target, from }) {
    const over = goTo(part, from, middleOf(target), 0.28), swing = within(part, 0.28, 0.88);
    return { x: over.x + Math.sin(swing * Math.PI * 7) * 20 * (swing > 0 ? 1 : 0), y: over.y, down: false, seen: seen(part) };
  } },

  // A smile, with the button down.
  draw: { ms: 3800, acts: 0.8, inks: true, at(part, { target }) {
    const { x, y } = middleOf(target), wide = Math.min(target.w, target.h, 320) * 0.3;
    const turn = Math.PI * (0.94 - 0.88 * ease(within(part, 0.18, 0.78)));
    return { x: x + Math.cos(turn) * wide, y: y + Math.sin(turn) * wide * 0.72, down: part > 0.18 && part < 0.78, seen: seen(part) };
  } },

  // Takes it down and up again.
  drag: { ms: 3600, acts: 0.4, at(part, { target, from }) {
    const over = goTo(part, from, middleOf(target), 0.3), way = Math.sin(ease(within(part, 0.4, 0.84)) * Math.PI * 2);
    return { x: over.x, y: over.y + way * 34, down: part > 0.36 && part < 0.86, seen: seen(part) };
  } },

  // All across it, up and down a little, as with a cloth.
  sweep: { ms: 4200, acts: 0.42, at(part, { target, from }) {
    const { x, y, w, h } = target, start = { x: x + w * 0.04, y: y + h / 2 };
    if (part < 0.24) return { ...goTo(part, from, start, 0.24), down: false, seen: seen(part) };
    const way = ease(within(part, 0.24, 0.9));
    return { x: start.x + w * 0.92 * way, y: start.y + Math.sin(way * Math.PI * 9) * h * 0.4, down: false, seen: seen(part) };
  } },
};
