// Draws the cursors (issue #168). Each look is a strategy with one job: draw(ctx, shape, px,
// accent) paints that shape on a square canvas of px pixels and gives the pixel that points.
// To add a look: write its strategy here and name it in src/core/cursors.mjs.

import { OUTLINES, PIXELS } from './cursor-shapes.mjs';

const BLACK = '#0b0b0d', WHITE = '#ffffff';
const BOX = 32;                  // the side of a normal cursor, which the measures below are in
const MARGIN = 1.4;              // keeps an edge from being cut off at the top left

// Layers from the back to the front, each { fill, edge, width }: the outline filled, and drawn
// around itself when it has a width.
const layered = layers => (ctx, shape, px) => {
  const { path, hot, turn = 0 } = OUTLINES[shape], unit = px / BOX, outline = new Path2D(path);
  ctx.scale(unit, unit);
  ctx.translate(MARGIN, MARGIN);
  if (turn) {
    ctx.translate(12, 12);
    ctx.rotate(turn * Math.PI / 180);
    ctx.translate(-12, -12);
  }
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const { fill, width = 0 } of layers) {
    ctx.fillStyle = ctx.strokeStyle = fill;
    ctx.lineWidth = width;
    if (width) ctx.stroke(outline);
    ctx.fill(outline, shape === 'not-allowed' ? 'evenodd' : 'nonzero');
  }
  return hot.map(v => (v + MARGIN) * unit);
};

const black = layered([{ fill: WHITE, width: 2.6 }, { fill: BLACK }]);
const white = layered([{ fill: BLACK, width: 2.6 }, { fill: WHITE }]);
// Clear glass cannot be seen on every page, so it is a pale body in a bright rim, on a dark line.
const glass = layered([{ fill: 'rgb(20 22 40 / 0.55)', width: 3 }, { fill: WHITE, width: 1.6 }, { fill: '#cdd6f6' }]);

const round = (ctx, r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(16, 16, r, 0, 2 * Math.PI); ctx.fill(); };
const bar = (ctx, w, h, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(16 - w / 2, 16 - h / 2, w, h, w / 2); ctx.fill(); };

// A dot, a target over a link, a bar in text. What has no such form is drawn in black.
const DOTS = {
  default: ctx => { round(ctx, 6, WHITE); round(ctx, 4.6, BLACK); },
  pointer: (ctx, accent) => {
    round(ctx, 11, WHITE);
    ctx.globalAlpha = 0.4;
    round(ctx, 9.8, accent || BLACK);
    ctx.globalAlpha = 1;
    round(ctx, 3.6, BLACK);
  },
  text: ctx => { bar(ctx, 4.8, 20, WHITE); bar(ctx, 2.4, 17.6, BLACK); },
};
const dot = (ctx, shape, px, accent) => {
  if (!DOTS[shape]) return black(ctx, shape, px);
  ctx.scale(px / BOX, px / BOX);
  DOTS[shape](ctx, accent);
  return [px / 2, px / 2];
};

// Whole pixels only, so that they stay sharp.
const pixel = (ctx, shape, px) => {
  const { art, hot } = PIXELS[shape], cell = Math.max(1, Math.floor(px / 16));
  art.forEach((row, y) => [...row].forEach((letter, x) => {
    if (letter === '.') return;
    ctx.fillStyle = letter === 'o' ? '#1d1d1f' : WHITE;
    ctx.fillRect(x * cell, y * cell, cell, cell);
  }));
  return hot.map(v => (v + 0.5) * cell);
};

const LOOKS = { black, white, glass, dot, pixel };
const USES_ACCENT = new Set(['dot']);

export const usesAccent = look => USES_ACCENT.has(look);

// Paints one cursor and gives the pixel that points. The system's own has no drawing here, so
// a picture of it is the white one, which it is closest to.
export function drawCursor(ctx, { look, shape, px, accent = '' }) {
  ctx.save();
  const hot = (LOOKS[look] ?? white)(ctx, shape, px, accent);
  ctx.restore();
  return hot.map(v => Math.min(px - 1, Math.max(0, Math.floor(v))));
}
