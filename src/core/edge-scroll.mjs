// How far a list scrolls by itself: while something is dragged near its top or bottom, faster the
// closer it gets to the edge, and for a row to come into view.

const EDGE_PX = 40;
const MOST_PX = 18;

// y: where the pointer is. box: the top and bottom of what scrolls.
export function edgePush(y, { top, bottom }) {
  const near = y < top + EDGE_PX ? y - (top + EDGE_PX) : y > bottom - EDGE_PX ? y - (bottom - EDGE_PX) : 0;
  return Math.max(-MOST_PX, Math.min(MOST_PX, Math.round(near / 3)));
}

// Where a list has to be scrolled to for a row to be in view and clear of its edges, or null if it
// is. row: { top, height } in the list. clear: how far from an edge, less where there is no room.
export function scrollToShow({ top, height }, { scrollTop, clientHeight }, clear = 0) {
  const room = Math.max(0, Math.min(clear, (clientHeight - height) / 2));
  const first = top - room, last = top + height + room - clientHeight;
  const to = first < scrollTop ? Math.max(0, first) : Math.max(scrollTop, last);
  return clientHeight && to !== scrollTop ? to : null;
}
