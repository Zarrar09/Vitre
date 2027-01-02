// A stand in for a site without an icon: its first letter on a colour taken from its name, so the
// same site always gets the same colour. Cached, as tabs update often.

import { drawingOf } from './icon.mjs';
import { brief, isHomePage, siteName } from '../core/address.mjs';
import { svgText } from '../core/svg-icon.mjs';

const KEEP = 500;
const letters = new Map();   // name -> address of its picture
const tiles = new Map();     // name of the icon -> { glyph, src }

const escaped = text => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const address = svg => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const plate = (fill, inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${fill}"/>${inside}</svg>`;
const lettering = text => `<text x="8" y="11.5" font-family="system-ui, sans-serif" font-size="${text.length > 1 ? 7.5 : 9.5}" font-weight="600" text-anchor="middle" fill="#fff">${escaped(text)}</text>`;

// A neutral tile with one of Vitre's own icons. A start page is Vitre's home, which is a search.
// The icon may change while Vitre runs (issue #59), and the tile with it.
function tileOf(name) {
  const glyph = drawingOf(name);
  if (tiles.get(name)?.glyph !== glyph) tiles.set(name, { glyph, src: address(plate('#8e8e93', svgText(glyph, { x: 3, y: 3, width: 10, height: 10, fill: '#fff', color: '#fff' }))) });
  return tiles.get(name).src;
}

function colourOf(name) {
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.codePointAt(0)) >>> 0;
  return `hsl(${hash % 360} 52% 50%)`;
}

// site: { url, title, name }; name is what someone calls it themselves, as they do a bookmark.
export function letterIcon({ url, title, name: called, written = false }) {
  if (!called && !written && url !== undefined && isHomePage(url)) return tileOf('search');
  let name = called || title || '', word = name;
  if (!called) {
    try {
      const host = new URL(brief(url)).hostname.replace(/^www\./, '');
      // Punycode hosts (xn--) would show an X; the title reads better for those.
      if (host && !(host.includes('xn--') && name)) { name = host; word = siteName(host); }
    } catch { /* not a URL with a host */ }
  }
  const letter = word.match(/[\p{L}\p{N}]/u)?.[0];
  // Only emoji or signs: a page somewhere, and nothing to call it by.
  return letter ? remembered(name, () => plate(colourOf(name), lettering(letter.toUpperCase()))) : tileOf('globe');
}

// Initials someone picked for a site.
export function initialsIcon(initials, site) {
  return remembered(`${initials}\n${site}`, () => plate(colourOf(site), lettering(initials)));
}

function remembered(name, drawn) {
  let src = letters.get(name);
  if (src) return src;
  src = address(drawn());
  if (letters.size > KEEP) letters.clear();
  letters.set(name, src);
  return src;
}
