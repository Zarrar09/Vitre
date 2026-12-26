// Small DOM helpers. Works in normal HTML documents and in Firefox chrome documents.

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

// A drawing of one shape or line. Without a viewBox it is in the pixels of where it is.
export function drawn(d, viewBox = null) {
  const [svg, path] = ['svg', 'path'].map(tag => document.createElementNS('http://www.w3.org/2000/svg', tag));
  if (viewBox) svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

// Whether el can be measured. Vitre is kept out of sight until its styles are in (vitre.mjs), and
// asking before that only has the window laid out for nothing.
export const measurable = el => el.closest('.vitre')?.style.display !== 'none';

// Where a child is without its transforms: a row that steps aside is still asked about its own place.
export function restingBox(el) {
  const parent = el.parentElement, from = parent.getBoundingClientRect(), inside = el.offsetParent === parent;
  const left = from.left + el.offsetLeft - (inside ? parent.scrollLeft - parent.clientLeft : parent.offsetLeft);
  const top = from.top + el.offsetTop - (inside ? parent.scrollTop - parent.clientTop : parent.offsetTop);
  return { left, top, width: el.offsetWidth, height: el.offsetHeight, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
}

// How far down in a list something is by the layout, whatever moves it and however far the list is
// scrolled.
export function placeIn(list, el) {
  return el.offsetTop - (el.offsetParent === list ? 0 : list.offsetTop + list.clientTop);
}

// Writes an attribute, or with null takes it away, only where that changes something: what watches
// an element is told of every write, also of the value that was there.
export function setAttr(el, name, value) {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name); else el.setAttribute(name, value);
}

export const setHidden = (el, hidden) => setAttr(el, 'hidden', hidden ? '' : null);

// Whether a dialog that has to be answered first lies over the window of el, such as one of the
// browser's own. Its keys come by here on their way, and are not for what is behind it.
export const behindDialog = el => !!el.ownerDocument.querySelector('dialog:modal');

// Where a pointer event is in the window. Firefox runs its own pages, such as its settings, in
// the browser's process, and their events come up to the window with positions counted from the
// page's own corner: the middle of the window, for a tile on the right of a split (issue #171).
export function pointerIn(win, e) {
  if (!e.view || e.view === win) return { x: e.clientX, y: e.clientY };
  const scale = e.view.devicePixelRatio / win.devicePixelRatio;   // the page may be zoomed
  return { x: e.screenX * scale - win.mozInnerScreenX, y: e.screenY * scale - win.mozInnerScreenY };
}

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
