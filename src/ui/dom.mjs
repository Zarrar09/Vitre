// Small DOM helpers. Works in normal HTML documents and in Firefox chrome documents.

import { ICONS, VIEWBOX } from './icons.mjs';
import { isHomePage, siteName } from '../core/address.mjs';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style' && typeof v === 'object') {
      // Custom properties need setProperty: assigning them to the style object does nothing.
      for (const [p, val] of Object.entries(v)) if (p.startsWith('--')) el.style.setProperty(p, val); else el.style[p] = val;
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Where a pointer event is in the window. Firefox runs its own pages, such as its settings, in
// the browser's process, and their events come up to the window with positions counted from the
// page's own corner: the middle of the window, for a tile on the right of a split (issue #171).
export function pointerIn(win, e) {
  if (!e.view || e.view === win) return { x: e.clientX, y: e.clientY };
  const scale = e.view.devicePixelRatio / win.devicePixelRatio;   // the page may be zoomed
  return { x: e.screenX * scale - win.mozInnerScreenX, y: e.screenY * scale - win.mozInnerScreenY };
}

// An inline SVG icon from Microsoft's Fluent System Icons (src/ui/icons.mjs), drawn in
// the current text colour. Sized by CSS; 18px unless a surface says otherwise.
export function icon(name) {
  const paths = ICONS[name] ?? ICONS.dot;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', VIEWBOX);
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'vt-svg');
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// The same icon as a CSS url(), to mask a colour with where Vitre does not make the element.
export function iconUrl(name) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX}">${(ICONS[name] ?? ICONS.dot).map(d => `<path d="${d}"/>`).join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// A stand in for a missing favicon: the site's first letter on a colour taken from its
// name, so the same site always gets the same colour. Cached, as tabs update often.
const letters = new Map();

// A start page is Vitre's home, which is a search: a neutral tile with the search glyph.
let homeIcon = null;
function homeTile() {
  const paths = ICONS.search.map(d => `<path d="${d}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#8e8e93"/>` +
    `<g transform="translate(3 3) scale(0.5)" fill="#fff">${paths}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function letterIcon(tab) {
  if (tab.url !== undefined && isHomePage(tab.url)) return (homeIcon ??= homeTile());
  let name = tab.title || '', word = name;
  try {
    const host = new URL(tab.url).hostname.replace(/^www\./, '');
    // Punycode hosts (xn--) would show an X; the title reads better for those.
    if (host && !(host.includes('xn--') && name)) { name = host; word = siteName(host); }
  } catch { /* not a URL with a host */ }
  let src = letters.get(name);
  if (src) return src;
  const ch = (word.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.codePointAt(0)) >>> 0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="hsl(${hash % 360} 52% 50%)"/>` +
    `<text x="8" y="11.5" font-family="system-ui, sans-serif" font-size="9.5" font-weight="600" text-anchor="middle" fill="#fff">${xml(ch)}</text></svg>`;
  src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  if (letters.size > 500) letters.clear();
  letters.set(name, src);
  return src;
}

function xml(s) { return s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`); }

// The click that ends a drag is not a click on what was dragged: keeps it from el. held: the
// button is still down, as when Escape cancels a drag, so the click comes after its release.
export function swallowClick(el, { held = false } = {}) {
  const stop = e => { e.stopPropagation(); e.preventDefault(); };
  const arm = () => {
    el.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 0);
  };
  if (held) el.ownerDocument.defaultView.addEventListener('pointerup', arm, { capture: true, once: true });
  else arm();
}

// FLIP: call before a DOM change, then call the returned function after it.
// Children that moved slide from their old place using transform only.
export function flip(container, motion, selector = ':scope > [data-id]') {
  const before = new Map();
  for (const el of container.querySelectorAll(selector)) before.set(el, el.getBoundingClientRect());
  return () => {
    if (motion.effective === 'off') return;
    for (const el of container.querySelectorAll(selector)) {
      const old = before.get(el);
      if (!old) continue;
      const now = el.getBoundingClientRect();
      const dx = old.left - now.left, dy = old.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      motion.animate(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { spring: 'snappy' });
    }
  };
}
