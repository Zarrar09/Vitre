// What a site's icon looks like, read from its pixels (issue #130), so the notch can put it on
// a tile it stands out from and take its colour for the level meter.
//
//   full    the icon fills its square, so it needs no tile
//   light   a light icon, which wants a dark tile
//   dark    anything else, which wants a light one
//   color   its strongest colour as [r, g, b], or null for a grey icon

const BINS = 12;

export function iconTone(data) {
  const bins = Array.from({ length: BINS }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  let covered = 0, light = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    if (a < 0.1) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    covered += a;
    light += a * (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min;
    if (c < 40) continue;
    const hue = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
    const bin = bins[Math.floor(hue / 6 * BINS) % BINS];
    const w = a * c;
    bin.weight += w; bin.r += w * r; bin.g += w * g; bin.b += w * b;
  }
  const pixels = data.length / 4;
  if (!covered) return { kind: 'dark', color: null };
  const top = bins.reduce((x, y) => (y.weight > x.weight ? y : x));
  // A speck of colour on a grey icon is not its colour.
  const color = top.weight > covered * 12 ? [top.r, top.g, top.b].map(v => Math.round(v / top.weight)) : null;
  const kind = covered / pixels > 0.88 ? 'full' : light / covered > 0.72 ? 'light' : 'dark';
  return { kind, color };
}
