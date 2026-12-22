// Where the notch sits (issue #148): how far down the window's edge, in percent, and how far in
// from it, in pixels.

export const PLACE = { min: 12, max: 88, middle: 50 };
export const GAP = { min: 0, max: 24 };
const SNAP = 2;               // percent: this close to the middle is the middle

const clamp = (v, { min, max }) => Math.min(max, Math.max(min, Math.round(v)));

// The place and the gap after a drag. y: the pointer from the top of the window, 0 to 1.
export function draggedTo({ y, gap }) {
  const place = clamp(y * 100, PLACE);
  return { place: Math.abs(place - PLACE.middle) <= SNAP ? PLACE.middle : place, gap: clamp(gap, GAP) };
}

// How much smaller the open notch is drawn in a window too low for it, 1 where there is room.
export function shrinkFor(tall, { room, top, bottom }) {
  return room && tall ? Math.min(1, Math.max(0, room - top - bottom) / tall) : 1;
}

// How far a notch of this height moves from its place, so that all of it is in the window.
// wish: where it would go by itself. at: the middle of its place, and room: the window's height.
export function keepInside(wish, { at, tall, room, top, bottom }) {
  const least = top + tall / 2 - at, most = room - bottom - tall / 2 - at;
  // Taller than the window: it leaves as much out at one end as at the other.
  return Math.round(least > most ? (least + most) / 2 : Math.min(most, Math.max(least, wish)));
}
