// A site's icon as a symbol in the text colour, like an app's clear icon on a phone (issues #135
// and #139), so it can be seen on any glass, light or dark. The symbol masks the text colour
// (glass.css), which follows the theme by itself. The icon stays in its own <img>, so the Site
// icons setting can bring its colours back with a style alone. In its own colours an icon that is
// all white or all black is still drawn as a symbol where it would be lost (issue #163). An
// icon's pixels are read once and the symbol is remembered.
//
// An icon someone gave to a site themselves (issue #59) stands in for the site's own wherever that
// is shown. An emoji and a photo keep their colours: they were picked for them.

import { h } from './dom.mjs';
import { initialsIcon, letterIcon } from './letter-icon.mjs';
import { iconGlyph } from '../core/icon-glyph.mjs';
import { givenKind, iconSiteOf } from '../core/given-icons.mjs';
import { svgText } from '../core/svg-icon.mjs';

const SIZE = 64;
const KEEP = 200;
const LARGEST = 1.8;         // a small mark on a plate is enlarged this much at most
const XHTML = 'http://www.w3.org/1999/xhtml';
const glyphs = new Map();    // icon address -> { src, tone } of the symbol, or null when it has none
const symbols = new Map();   // the same, for icons that came with a one-tone drawing of their own
const reading = new Map();   // icon address -> a promise of the same, while it is worked out
const shown = new WeakMap();   // <img> -> the site it stands for
let given = new Map();       // site -> address of the icon someone gave it
let coloured = new Set();    // the addresses of those that keep their colours

// The address of the icon a site has here: the one given to it, its own, or its letter.
// site: { url, title, icon, name }, as a tab, a bookmark or a page of the history is.
export function siteIcon(site) {
  return (given.size && given.get(iconSiteOf(site.url))) || site.icon || letterIcon(site);
}

// Puts a site's icon into an <img>, and does nothing when it already shows it. An <img> with the
// class vt-own-colours keeps the site's colours whatever the setting.
export function showSiteIcon(img, site) {
  shown.set(img, site);
  const src = siteIcon(site);
  if (img.getAttribute('src') === src) return;
  img.setAttribute('src', src);
  if (coloured.has(src)) { mark(img, undefined); return; }
  const glyph = symbols.get(src) ?? glyphs.get(src);
  mark(img, glyph);
  if (glyph === undefined) read(src, img.ownerDocument).then(glyph => { if (img.getAttribute('src') === src) mark(img, glyph); });
}

// drawn: the one-tone drawings the host has for icons of its own, as address -> SVG text.
export function setSymbols(drawn = new Map()) {
  for (const [src, svg] of drawn) symbols.set(src, { src: svgSource(svg), tone: null });
}

// The icon on a clear glass tile.
export function iconTile(site) {
  const img = h('img', { alt: '', draggable: 'false' });
  showSiteIcon(img, site);
  const tile = h('span', { class: 'vt-tile' }, img);
  showContainer(tile, site);
  return tile;
}

// The container a tab is in, as a ring in its colour around the icon (issue #221). holder: the
// element around the icon, which glass.css or the view itself puts the ring on.
export function showContainer(holder, { container } = {}) {
  if ((holder.dataset.container ?? '') === (container?.colour ?? '')) return;
  if (container) {
    holder.dataset.container = container.colour;
    holder.style.setProperty('--vt-container', container.colour);
  } else {
    delete holder.dataset.container;
    holder.style.removeProperty('--vt-container');
  }
}

// The icons given to sites, by site, as given-icons.mjs has them. Those on screen follow.
export function setGivenIcons(sites, doc) {
  given = new Map([...sites].map(([site, value]) => [site, sourceOf[givenKind(value)](value, site)]));
  coloured = new Set([...sites].filter(([, value]) => ['emoji', 'photo'].includes(givenKind(value))).map(([site]) => given.get(site)));
  redrawSiteIcons(doc);
}

export function redrawSiteIcons(doc) {
  for (const img of doc.images) if (shown.has(img)) showSiteIcon(img, shown.get(img));
}

const sourceOf = {
  emoji: value => svgSource(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><text x="8" y="8" font-size="13" text-anchor="middle" dominant-baseline="central">${value}</text></svg>`),
  initials: (value, site) => initialsIcon(value, site),
  photo: value => value,
  drawing: value => svgSource(svgText(value, { width: SIZE, height: SIZE })),
};
const svgSource = svg => `data:image/svg+xml,${encodeURIComponent(svg)}`;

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
