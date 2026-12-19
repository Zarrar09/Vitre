// A site's icon as a symbol on a clear glass tile, like an app's clear icon on a phone (issue
// #135). The symbol is a mask over the text colour, so it follows the theme by itself. An icon's
// pixels are read once and the symbol is remembered.

import { h } from './dom.mjs';
import { iconGlyph } from '../core/icon-glyph.mjs';

const SIZE = 64;
const KEEP = 200;
const LARGEST = 1.8;         // a small mark on a plate is enlarged this much at most
const glyphs = new Map();    // icon address -> the symbol's address, or null when it has none

export function iconTile(src) {
  const tile = h('span', { class: 'vt-tile' });
  if (glyphs.has(src)) { paint(tile, src, glyphs.get(src)); return tile; }
  const img = h('img', { src, alt: '' });
  img.addEventListener('load', () => paint(tile, src, read(src, img)), { once: true });
  return tile;
}

// Without a symbol the icon itself is drawn in greys.
function paint(tile, src, glyph) {
  tile.replaceChildren(glyph
    ? h('span', { class: 'vt-glyph', style: { '--vt-glyph': `url("${glyph}")` } })
    : h('img', { class: 'vt-glyph-plain', src, alt: '', draggable: 'false' }));
}

// Outside the browser's own window an icon from elsewhere cannot be read.
function read(src, img) {
  let glyph = null;
  try { glyph = draw(img); } catch { /* drawn as it is */ }
  if (glyphs.size >= KEEP) glyphs.delete(glyphs.keys().next().value);
  glyphs.set(src, glyph);
  return glyph;
}

function draw(img) {
  const canvas = () => Object.assign(img.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), { width: SIZE, height: SIZE });
  const from = canvas(), to = canvas();
  const ctx = from.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const pixels = ctx.getImageData(0, 0, SIZE, SIZE);
  const found = iconGlyph(pixels.data, SIZE);
  if (!found) return null;
  for (let i = 0; i < found.alpha.length; i++) pixels.data.set([255, 255, 255, found.alpha[i]], i * 4);
  ctx.putImageData(pixels, 0, 0);
  // Every symbol fills its box, whatever room its site left around it.
  const side = Math.max(found.box.size, SIZE / LARGEST);
  const pad = (side - found.box.size) / 2;
  to.getContext('2d').drawImage(from, found.box.x - pad, found.box.y - pad, side, side, 0, 0, SIZE, SIZE);
  return to.toDataURL();
}
