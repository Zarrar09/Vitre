// Draws what is on a page of the pad (src/core/ink.mjs) into a canvas. A stroke is a row of
// curves from the middle of one step to the middle of the next, around the point between them,
// which has no corners. Each curve stands once its next point is known, so a stroke under the
// pen is drawn a curve at a time and never twice.

import { boundsOf, meets } from '../core/ink.mjs';

// A line of text is as high as the lines of lined paper are apart (pad.css).
export const TEXT_STYLE = { size: 22, line: 32, font: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' };

export const PENS = {
  pen: { name: 'Pen', sizes: [2.2, 3.4, 6], swells: true },
  marker: { name: 'Marker', sizes: [5, 9, 16], swells: false },
  highlighter: { name: 'Highlighter', sizes: [14, 22, 34], swells: false, alpha: 0.4 },
};

const mid = (points, i, n) => (points[i * 3 - 3 + n] + points[i * 3 + n]) / 2;

// The curves around points `from` and on, as far as they stand; returns where to go on.
export function paintCurves(ctx, points, size, from = 1) {
  const last = points.length / 3 - 1;
  let i = from;
  while (i < last) {
    const width = points[i * 3 + 2];
    ctx.beginPath();
    ctx.lineWidth = size * width;
    ctx.moveTo(i === 1 ? points[0] : mid(points, i, 0), i === 1 ? points[1] : mid(points, i, 1));
    // As many at once as are as wide: one for a pen that swells, all for one that does not.
    do {
      ctx.quadraticCurveTo(points[i * 3], points[i * 3 + 1], mid(points, i + 1, 0), mid(points, i + 1, 1));
      i++;
    } while (i < last && Math.abs(points[i * 3 + 2] - width) < 0.02);
    ctx.stroke();
  }
  return Math.max(from, last);
}

// From where the curves stop to the pointer. ahead: where it is likely to go next, [x, y, ...].
export function paintTip(ctx, points, size, ahead = []) {
  const last = points.length / 3 - 1, x = points[last * 3], y = points[last * 3 + 1];
  ctx.beginPath();
  ctx.lineWidth = size * points[last * 3 + 2];
  if (last > 1) ctx.moveTo(mid(points, last, 0), mid(points, last, 1)); else ctx.moveTo(points[0], points[1]);
  ctx.lineTo(x, y);   // a line of no length is a dot, the ends being round
  for (let i = 0; i < ahead.length; i += 2) ctx.lineTo(ahead[i], ahead[i + 1]);
  ctx.stroke();
}

export function readyFor(ctx, colour) {
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle = colour;
}

function paintStroke(ctx, { pen, points, size }, colour) {
  const { alpha } = PENS[pen];
  readyFor(ctx, colour);
  if (!alpha) { paintCurves(ctx, points, size); paintTip(ctx, points, size); return; }
  // A see-through stroke in one go, or it would be darker where its curves meet.
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'multiply';
  const last = points.length / 3 - 1;
  ctx.beginPath();
  ctx.lineWidth = size;
  ctx.moveTo(points[0], points[1]);
  for (let i = 1; i < last; i++) ctx.quadraticCurveTo(points[i * 3], points[i * 3 + 1], mid(points, i + 1, 0), mid(points, i + 1, 1));
  ctx.lineTo(points[last * 3], points[last * 3 + 1]);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// ---- Words

const fontOf = ctx => { ctx.font = `${TEXT_STYLE.size}px ${TEXT_STYLE.font}`; ctx.textBaseline = 'middle'; };

// A text's lines, broken between words where they get wider than `w`.
export function linesOf(ctx, text, w) {
  fontOf(ctx);
  return text.split('\n').flatMap(line => {
    const lines = [];
    let now = '';
    for (const word of line.split(/(?<= )/)) {
      if (now && ctx.measureText((now + word).trimEnd()).width > w) { lines.push(now); now = ''; }
      now += word;
    }
    return [...lines, now];
  });
}

export function sizeOfText(ctx, text, w) {
  const lines = linesOf(ctx, text, w);
  return { w: Math.ceil(Math.max(...lines.map(l => ctx.measureText(l.trimEnd()).width))) + 1, h: lines.length * TEXT_STYLE.line };
}

function paintText(ctx, { text, x, y, w }, colour) {
  const lines = linesOf(ctx, text, w);
  ctx.fillStyle = colour;
  lines.forEach((line, i) => ctx.fillText(line, x, y + (i + 0.5) * TEXT_STYLE.line));
}

// colours: by the names items have them under. pictures: src -> what can be drawn, of those that
// are loaded. part: the only part of the sheet to draw, emptied first.
export function paint(ctx, items, { colours, pictures, part = null }) {
  ctx.save();
  if (part) {
    ctx.beginPath();
    ctx.rect(part.x, part.y, part.r - part.x, part.b - part.y);
    ctx.clip();
    ctx.clearRect(part.x, part.y, part.r - part.x, part.b - part.y);
  }
  for (const item of items) {
    if (part && !meets(boundsOf(item), part)) continue;
    if (item.kind === 'stroke') paintStroke(ctx, item, colours[item.colour]);
    else if (item.kind === 'text') paintText(ctx, item, colours[item.colour]);
    else if (pictures.has(item.src)) ctx.drawImage(pictures.get(item.src), item.x, item.y, item.w, item.h);
  }
  ctx.restore();
}
