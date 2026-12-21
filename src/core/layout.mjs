// Where the tab launcher puts its tabs, as numbers alone: a round dial, a list or a grid of
// cards. Each gives the box of its panel, which opens at the pointer (anchor), kept inside the
// window (viewport). `at` is a layout that is already open: it keeps its corner, so nothing moves
// under the pointer while someone types.

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
const roomOn = (radius, spacing) => Math.floor((TAU * radius) / spacing + 1e-9);

// ---- The dial

// The radii of its rings. One ring grows with its tabs, up to `single` of them. More than that
// take as many rings as they need, `gap` apart.
export function dialRadii(count, { radius, spacing, gap, single }) {
  if (count <= single) return [Math.max(radius, (count * spacing) / TAU)];
  const radii = [];
  for (let room = 0; room < count; room += roomOn(radii.at(-1), spacing)) radii.push(radius + radii.length * gap);
  return radii;
}

// How many tabs go on each ring, so that they are about as far apart on all of them. The inner
// one alone, while it has room.
export function spreadOnRings(count, radii, spacing) {
  if (count <= roomOn(radii[0], spacing)) return [count];
  let left = count, length = radii.reduce((a, r) => a + r, 0);
  return radii.map(r => {
    const n = Math.round((left * r) / length);
    left -= n;
    length -= r;
    return n;
  });
}

// Tabs on rings around the pointer, the first at the top of the inner ring and on clockwise.
// spacing: room along a ring for each. edge: from the last ring to the rim.
// Returns { center, radii, size, items }: size is the dial's radius, and each item has its place
// from the centre, x and y, and its ring and angle.
export function dialLayout({ count, anchor, radius, spacing, gap, single, edge, viewport, margin = 12, at = null }) {
  const radii = at?.radii ?? dialRadii(count, { radius, spacing, gap, single });
  const size = radii.at(-1) + edge;
  const center = at?.center ?? {
    x: clamp(anchor.x, size + margin, viewport.width - size - margin),
    y: clamp(anchor.y, size + margin, viewport.height - size - margin),
  };
  const items = spreadOnRings(count, radii, spacing).flatMap((n, ring) => Array.from({ length: n }, (_, i) => {
    // Every other ring is turned by half a step, so its tabs sit between those next to it.
    const angle = -TAU / 4 + (TAU * (i + (ring % 2) / 2)) / n;
    return { x: radii[ring] * Math.cos(angle), y: radii[ring] * Math.sin(angle), ring, angle };
  }));
  return { center, radii, size, items };
}

const turnBetween = (a, b) => {
  const d = Math.abs(a - b) % TAU;
  return d > Math.PI ? TAU - d : d;
};

// The tab a point on the dial is aimed at: on the ring closest to it, the one closest in
// direction. x, y: from the centre. -1 with no tabs.
export function dialAim({ items, radii }, x, y) {
  const far = Math.hypot(x, y), angle = Math.atan2(y, x);
  const off = it => Math.abs(radii[it.ring] - far);
  let best = -1;
  items.forEach((it, i) => {
    const was = items[best];
    if (!was || off(it) < off(was) || (off(it) === off(was) && turnBetween(it.angle, angle) < turnBetween(was.angle, angle))) best = i;
  });
  return best;
}

// The closest item in a direction from another, for the arrow keys, or null.
export function itemTowards(items, from, { x, y }) {
  const at = items[from], angle = Math.atan2(y, x);
  let best = null, nearest = Infinity;
  items.forEach((it, i) => {
    const far = Math.hypot(it.x - at.x, it.y - at.y);
    if (i === from || far >= nearest || turnBetween(Math.atan2(it.y - at.y, it.x - at.x), angle) >= Math.PI / 2.2) return;
    best = i;
    nearest = far;
  });
  return best;
}

// ---- The list

// Opens down and to the right of the pointer, and to the other side where there is no room.
// header: the height of what is over the rows. most: rows shown at once; the rest scroll.
export function listLayout({ count, anchor, row, width, header = 0, padding = 8, most = Infinity, viewport, margin = 12, offset = 10, at = null }) {
  const around = header + padding * 2;
  const room = viewport.height - margin - (at?.y ?? margin) - around;
  const rows = Math.min(count, Math.max(1, Math.min(most, Math.floor(room / row))));
  const height = around + rows * row;
  const box = { width, height, rows, scrolls: count > rows };
  if (at) return { ...box, x: at.x, y: at.y };
  const left = anchor.x + offset + width + margin > viewport.width;
  // Above the pointer only where it fits; otherwise it slides up just enough.
  const above = anchor.y + offset + height + margin > viewport.height && anchor.y - offset - height >= margin;
  return {
    ...box,
    x: clamp(left ? anchor.x - offset - width : anchor.x + offset, margin, viewport.width - width - margin),
    y: clamp(above ? anchor.y - offset - height : anchor.y + offset, margin, viewport.height - height - margin),
  };
}

// ---- The cards

// Rows of cards, as even as they can be, around the pointer. across: the most in a row. most: rows
// shown at once.
export function gridLayout({ count, anchor, card, gap, header = 0, padding, across = Infinity, most = 3, viewport, margin = 16, at = null }) {
  const fits = (space, size) => Math.max(1, Math.floor((space + gap) / (size + gap)));
  const widest = Math.min(across, fits(viewport.width - margin * 2 - padding * 2, card.width));
  const cols = at?.cols ?? Math.min(widest, Math.ceil(count / Math.min(most, Math.ceil(count / widest))));
  const all = Math.ceil(count / cols);
  const rows = Math.min(all, most, fits(viewport.height - margin - (at?.y ?? margin) - header - padding, card.height));
  const width = padding * 2 + cols * (card.width + gap) - gap;
  const height = header + padding + rows * (card.height + gap) - gap;
  return {
    cols, rows, width, height, scrolls: all > rows,
    x: at?.x ?? clamp(anchor.x - width / 2, margin, viewport.width - width - margin),
    y: at?.y ?? clamp(anchor.y - height / 2, margin, viewport.height - height - margin),
  };
}
