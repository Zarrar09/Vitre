// A site's icon as a symbol in the text colour, like an app's clear icon on a phone (issues #135
// and #139), so it can be seen on any glass, light or dark. The symbol masks the text colour
// (glass.css), which follows the theme by itself. The icon stays in its own <img>, so the Site
// icons setting can bring its colours back with a style alone. In its own colours an icon that is
// all white or all black is still drawn as a symbol where it would be lost (issue #163). An
// icon's pixels are read once and the symbol is remembered.

import { h } from './dom.mjs';
import { iconGlyph } from '../core/icon-glyph.mjs';

const SIZE = 64;
const KEEP = 200;
const LARGEST = 1.8;         // a small mark on a plate is enlarged this much at most
const XHTML = 'http://www.w3.org/1999/xhtml';
const glyphs = new Map();    // icon address -> { src, tone } of the symbol, or null when it has none
const reading = new Map();   // icon address -> a promise of the same, while it is worked out

// Puts the icon at src into an <img>, and does nothing when it already shows it. An <img> with the
// class vt-own-colours keeps the site's colours whatever the setting.
export function showSiteIcon(img, src) {
  if (img.getAttribute('src') === src) return;
  img.setAttribute('src', src);
  mark(img, glyphs.get(src));
  if (!glyphs.has(src)) read(src, img.ownerDocument).then(glyph => { if (img.getAttribute('src') === src) mark(img, glyph); });
}

// The icon on a clear glass tile.
export function iconTile(src) {
  const img = h('img', { alt: '', draggable: 'false' });
  showSiteIcon(img, src);
  return h('span', { class: 'vt-tile' }, img);
}

// glyph: the symbol, null for an icon that has none and is drawn in greys, or undefined while
// that is not known yet.
function mark(img, glyph) {
  img.classList.toggle('vt-glyph', !!glyph);
  img.classList.toggle('vt-glyph-plain', glyph === null);
  if (glyph?.tone) img.dataset.vtTone = glyph.tone; else delete img.dataset.vtTone;
  if (glyph) img.style.setProperty('--vt-glyph', `url("${glyph.src}")`); else img.style.removeProperty('--vt-glyph');
}

// The icon is read from an <img> of its own. The one on screen may still hold the icon before it
// when it says that it has loaded, as when a new tab gets its page.
function read(src, doc) {
  if (!reading.has(src)) reading.set(src, load(src, doc).finally(() => reading.delete(src)));
  return reading.get(src);
}

async function load(src, doc) {
  const img = doc.createElementNS(XHTML, 'img');
  img.src = src;
  try { await img.decode(); } catch { return undefined; }   // not there, now
  let glyph = null;
  // Outside the browser's own window an icon from elsewhere cannot be read, and is drawn as it is.
  try { glyph = draw(img); } catch { /* it stays null */ }
  if (glyphs.size >= KEEP) glyphs.delete(glyphs.keys().next().value);
  glyphs.set(src, glyph);
  return glyph;
}

function draw(img) {
  const canvas = () => Object.assign(img.ownerDocument.createElementNS(XHTML, 'canvas'), { width: SIZE, height: SIZE });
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
  return { src: to.toDataURL(), tone: found.tone };
}
