// Pure layout math for the cursor tab launcher.

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

// How many items each ring holds. Outer rings hold more, in proportion to their circumference.
export function ringCapacities(count, { radius, perRing, ringGap }) {
  const caps = [];
  let left = count, k = 0;
  while (left > 0) {
    const r = radius + k * ringGap;
    const cap = Math.max(1, Math.round(perRing * (r / radius)));
    caps.push(Math.min(cap, left));
    left -= cap;
    k++;
  }
  return caps;
}

// Places `count` items on rings around a point.
// Returns the (possibly moved) centre, one { x, y, ring, angle } per item in input order,
// the outer edge, and the radius and ring gap used, which pointer aim needs.
export function radialLayout({
  count,
  center,
  radius = 150,
  perRing = 10,
  ringGap = 76,
  itemSize = 64,
  startAngle = -Math.PI / 2,
  viewport,
  margin = 12,
}) {
  if (count <= 0) return { center: { ...center }, items: [], outer: 0, radius, ringGap };
  const caps = ringCapacities(count, { radius, perRing, ringGap });
  const outer = radius + (caps.length - 1) * ringGap + itemSize / 2;
  const c = viewport
    ? {
      x: clamp(center.x, outer + margin, viewport.width - outer - margin),
      y: clamp(center.y, outer + margin, viewport.height - outer - margin),
    }
    : { ...center };

  const items = [];
  caps.forEach((n, ring) => {
    const r = radius + ring * ringGap;
    // Offset alternate rings by half a step so items do not line up radially.
    const offset = ring % 2 ? Math.PI / n : 0;
    for (let i = 0; i < n; i++) {
      const angle = startAngle + offset + (TAU * i) / n;
      items.push({ x: c.x + r * Math.cos(angle), y: c.y + r * Math.sin(angle), ring, angle });
    }
  });
  return { center: c, items, outer, radius, ringGap };
}

// A vertical list that opens down and to the right of the anchor, flipping when it would overflow.
// Returns the panel box, how many rows fit, and the row positions.
// most: rows shown at once at the most; the rest scroll.
// at: the corner of a list that is already open, which stays there as its rows change.
export function listLayout({
  count,
  anchor,
  itemHeight = 40,
  width = 300,
  padding = 8,
  header = 0,
  viewport,
  margin = 12,
  offset = 10,
  most = Infinity,
  at = null,
}) {
  const top = at ? at.y : margin;
  const maxRows = Math.max(1, Math.min(most, Math.floor((viewport.height - margin - top - padding * 2 - header) / itemHeight)));
  const rows = Math.min(count, maxRows);
  const height = header + padding * 2 + rows * itemHeight;
  if (at) return { x: at.x, y: at.y, width, height, rows, flipX: false, flipY: false, items: [], scrolls: count > rows };
  let x = anchor.x + offset, y = anchor.y + offset, flipX = false, flipY = false;
  if (x + width + margin > viewport.width) { x = anchor.x - offset - width; flipX = true; }
  // Above the anchor only where it fits there; otherwise it slides up just enough to fit.
  if (y + height + margin > viewport.height && anchor.y - offset - height >= margin) { y = anchor.y - offset - height; flipY = true; }
  x = clamp(x, margin, viewport.width - width - margin);
  y = clamp(y, margin, viewport.height - height - margin);
  const items = Array.from({ length: rows }, (_, i) => ({ x, y: y + header + padding + i * itemHeight }));
  return { x, y, width, height, rows, flipX, flipY, items, scrolls: count > rows };
}

// A row of overlapping page cards centred on the anchor, as many as fit across the viewport.
// Returns the row box, how many cards fit, and each card's top left corner.
export function stackLayout({ count, anchor, cardWidth = 220, cardHeight = 172, step = 136, viewport, margin = 16 }) {
  const fit = Math.max(1, Math.floor((viewport.width - margin * 2 - cardWidth) / step) + 1);
  const cols = Math.max(0, Math.min(count, fit));
  const width = cols ? cardWidth + (cols - 1) * step : 0;
  const x = clamp(anchor.x - width / 2, margin, viewport.width - width - margin);
  const y = clamp(anchor.y - cardHeight / 2, margin, viewport.height - cardHeight - margin);
  const items = Array.from({ length: cols }, (_, i) => ({ x: x + i * step, y }));
  return { x, y, width, height: cardHeight, cols, items, scrolls: count > cols };
}

// Index of the item nearest to a direction from the centre, for arrow keys and pointer aim.
export function nearestByAngle(items, center, angle) {
  let best = -1, bestDiff = Infinity;
  items.forEach((it, i) => {
    const a = Math.atan2(it.y - center.y, it.x - center.x);
    let d = Math.abs(a - angle) % TAU;
    if (d > Math.PI) d = TAU - d;
    const score = d + it.ring * 0.05;
    if (score < bestDiff) { bestDiff = score; best = i; }
  });
  return best;
}
