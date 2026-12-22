// How far a list scrolls by itself while something is dragged near its top or bottom: faster the
// closer it gets to the edge, and nothing away from it.

const EDGE_PX = 40;
const MOST_PX = 18;

// y: where the pointer is. box: the top and bottom of what scrolls.
export function edgePush(y, { top, bottom }) {
  const near = y < top + EDGE_PX ? y - (top + EDGE_PX) : y > bottom - EDGE_PX ? y - (bottom - EDGE_PX) : 0;
  return Math.max(-MOST_PX, Math.min(MOST_PX, Math.round(near / 3)));
}
