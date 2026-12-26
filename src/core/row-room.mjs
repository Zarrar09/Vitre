// How rows make room for one that is held over them (issue #303): each goes to where it will be
// once that one is let go, so the gap is its place and nothing jumps at the end. The rows of a
// section are all one size, in a column or in a grid.
//
// places: where the rows are at rest, as { x, y }, in order. held: which of them is held. to: its
// place among the others. Returns how far each goes; for the held one that is the way to the gap.
export function roomFor(places, held, to) {
  const order = places.map((_, row) => row).filter(row => row !== held);
  order.splice(to, 0, held);
  const ways = [];
  order.forEach((row, slot) => { ways[row] = { x: places[slot].x - places[row].x, y: places[slot].y - places[row].y }; });
  return ways;
}
