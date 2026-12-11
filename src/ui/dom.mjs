// Small DOM helpers. Works in normal HTML documents and in Firefox chrome documents.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Builds an inline SVG icon from a path list. Icons are 16x16, stroke based.
export function icon(name) {
  const paths = ICONS[name] ?? ICONS.dot;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'vt-svg');
  for (const d of paths) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const ICONS = {
  plus: ['M8 3v10M3 8h10'],
  close: ['M4.5 4.5l7 7M11.5 4.5l-7 7'],
  gear: ['M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', 'M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4'],
  orbit: ['M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z', 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2z'],
  speaker: ['M2.5 6h2.5l3-2.5v9L5 10H2.5z', 'M10.5 5.5a3.5 3.5 0 0 1 0 5', 'M12 4a5.5 5.5 0 0 1 0 8'],
  sleep: ['M4 4h4l-4 5h4', 'M9 9h3l-3 3.5h3'],
  pin: ['M6 2.5h4l-.5 4 2 2H4.5l2-2z', 'M8 8.5V14'],
  dot: ['M8 7a1 1 0 1 0 0 2 1 1 0 0 0 0-2z'],
  chevron: ['M6 4l4 4-4 4'],
  search: ['M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z', 'M10.3 10.3l3.2 3.2'],
  folder: ['M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z'],
};

// A stand in for a missing favicon: the site's first letter on a colour taken from its
// name, so the same site always gets the same colour. Cached, as tabs update often.
const letters = new Map();

export function letterIcon(tab) {
  let name = tab.title || '';
  try {
    const host = new URL(tab.url).hostname.replace(/^www\./, '');
    // Punycode hosts (xn--) would show an X; the title reads better for those.
    if (host && !(host.startsWith('xn--') && name)) name = host;
  } catch { /* not a URL with a host */ }
  let src = letters.get(name);
  if (src) return src;
  const ch = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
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
