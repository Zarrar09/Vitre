// Crystal glass (issue #48). The background seen through the sidebar bends at its rounded
// edges the way thick glass bends light, under a bright rim and a soft light that follows the
// pointer.
// Vitre paints the background itself (issue #100), so the panel always sits over a background
// it knows. The lens draws that same background again inside the panel, lined up with the
// window, and bends it with an SVG displacement filter. That is ordinary filter painting,
// rasterised once and cached while nothing changes, with no backdrop filter and no GPU
// filter path that web pages would share.

const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';
// Encoded maps by size, shared by every window. Building one is real work (a pass over every
// pixel and a PNG encode), so it happens once per size and never while the sidebar moves
// (issue #118). A few sizes at most: the sidebar's width and the window's height.
const MAPS = new Map();
const MAX_MAPS = 4;
const MARGIN = 24;        // the lens reaches this far past the panel, so edges sample real pixels
let filterSeq = 0;

// The displacement map for a rounded rectangle of w x h (radius r) drawn margin pixels in
// from each side of the map. Inside a band of bezel pixels along the edge, each pixel points
// outwards, harder towards the edge, so the filter pulls the background in from beyond the
// edge and compresses it there, as the curved rim of a lens does. Red is x, green is y, 128 is
// no movement. Returns RGBA bytes for (w + 2 margin) x (h + 2 margin).
export function displacementMap(w, h, { radius = 16, bezel = 18, margin = MARGIN } = {}) {
  const W = Math.max(1, Math.round(w + 2 * margin)), H = Math.max(1, Math.round(h + 2 * margin));
  const out = new Uint8ClampedArray(W * H * 4);
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const hx = w / 2 - r, hy = h / 2 - r;
  const cx = W / 2, cy = H / 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - cx, py = y + 0.5 - cy;
      const qx = Math.abs(px) - hx, qy = Math.abs(py) - hy;
      // Signed distance to the rounded edge, negative inside, and the outward normal.
      let nx, ny, dist;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        dist = len - r;
        nx = (qx / len) * Math.sign(px);
        ny = (qy / len) * Math.sign(py);
      } else if (qx > qy) {
        dist = qx - r; nx = Math.sign(px); ny = 0;
      } else {
        dist = qy - r; nx = 0; ny = Math.sign(py);
      }
      const depth = -dist;
      const i = (y * W + x) * 4;
      let m = 0;
      if (depth >= 0 && depth < bezel) {
        const t = 1 - depth / bezel;
        m = t * t * (3 - 2 * t);   // smoothstep: flat inside, steep at the rim
      }
      out[i] = 128 + Math.round(127 * nx * m);
      out[i + 1] = 128 + Math.round(127 * ny * m);
      out[i + 2] = 128;
      out[i + 3] = 255;
    }
  }
  return { data: out, width: W, height: H };
}

// The lens for one glass panel.
export class GlassLens {
  #panel; #settings; #motion; #doc; #win;
  #observer = null;
  #attrs = null;
  #filter; #image; #blur; #map;
  #layer; #bg; #light;
  #size = '';
  #pending = 0;
  #frame = 0;
  #unsubs = [];

  constructor({ panel, settings, motion = null }) {
    this.#panel = panel;
    this.#settings = settings;
    this.#motion = motion;
    this.#doc = panel.ownerDocument;
    this.#win = this.#doc.defaultView;
    const id = `vt-lens-${++filterSeq}`;
    const svg = this.#doc.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'vt-lens-defs');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    this.#filter = this.#doc.createElementNS(SVG, 'filter');
    for (const [k, v] of Object.entries({ id, x: '0', y: '0', width: '1', height: '1', filterUnits: 'objectBoundingBox', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) this.#filter.setAttribute(k, v);
    this.#image = this.#doc.createElementNS(SVG, 'feImage');
    for (const [k, v] of Object.entries({ x: '0', y: '0', preserveAspectRatio: 'none', result: 'map' })) this.#image.setAttribute(k, v);
    this.#blur = this.#doc.createElementNS(SVG, 'feGaussianBlur');
    for (const [k, v] of Object.entries({ in: 'SourceGraphic', stdDeviation: '0', result: 'soft' })) this.#blur.setAttribute(k, v);
    this.#map = this.#doc.createElementNS(SVG, 'feDisplacementMap');
    for (const [k, v] of Object.entries({ in: 'soft', in2: 'map', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G' })) this.#map.setAttribute(k, v);
    this.#filter.append(this.#image, this.#blur, this.#map);
    svg.append(this.#filter);

    this.#bg = this.#doc.createElementNS(XHTML, 'div');
    this.#bg.className = 'vt-lens-bg';
    this.#layer = this.#doc.createElementNS(XHTML, 'div');
    this.#layer.className = 'vt-lens';
    this.#layer.setAttribute('aria-hidden', 'true');
    this.#layer.style.filter = `url(#${id})`;
    this.#layer.append(this.#bg, svg);
    this.#light = this.#doc.createElementNS(XHTML, 'div');
    this.#light.className = 'vt-lens-light';
    this.#light.setAttribute('aria-hidden', 'true');
    panel.prepend(this.#layer, this.#light);

    this.#observer = new this.#win.ResizeObserver(() => this.#schedule());
    this.#observer.observe(panel);
    this.onMove = e => this.#pointer(e);
    this.onLeave = () => this.#light.style.removeProperty('--vt-light');
    panel.addEventListener('pointermove', this.onMove);
    panel.addEventListener('pointerleave', this.onLeave);
    this.#win.addEventListener('resize', this.#onResize);
    // Showing, hiding and the glass kind change attributes on the root, not the panel's size.
    // Those are cheap with the map kept, so they apply at once, in step with the slide.
    this.#attrs = new this.#win.MutationObserver(() => this.update());
    if (panel.parentElement) this.#attrs.observe(panel.parentElement, { attributes: true, attributeFilter: ['data-vt-sidebar', 'data-vt-backdrop', 'data-vt-bg'] });
    for (const key of ['appearance.lens', 'appearance.sidebarGlass', 'appearance.blur', 'appearance.radius', 'appearance.transparency']) {
      this.#unsubs.push(settings.on(key, () => this.#schedule()));
    }
    this.#schedule();
  }

  #onResize = () => this.#schedule();

  // On when asked for, with glass showing, and transparency not reduced.
  get on() {
    const s = this.#settings;
    if (!s.get('appearance.lens')) return false;
    // Reduced transparency, by setting or by the system, makes the backdrop solid.
    return this.#panel.parentElement?.dataset.vtBackdrop !== 'solid';
  }

  #schedule() {
    clearTimeout(this.#pending);
    this.#pending = setTimeout(() => this.update(), 60);
  }

  // Lines the background up with the window and rebuilds the map when the size changed.
  update() {
    const panel = this.#panel;
    const root = panel.parentElement;
    const on = this.on && panel.getClientRects().length > 0;
    // The lens stays on while the panel slides out and while it is hidden: a hidden panel is
    // not painted, so it costs nothing, and the glass does not change look mid-slide.
    root?.toggleAttribute('data-vt-lens', on);
    if (!on || root?.dataset.vtSidebar === 'hidden') return;
    const box = panel.getBoundingClientRect();
    const style = this.#win.getComputedStyle(panel);
    const radius = parseFloat(style.borderTopLeftRadius) || 0;
    // Before the panel's own transform: the slide in moves the whole lens with it.
    const rootBox = root.getBoundingClientRect();
    const left = rootBox.left + panel.offsetLeft, top = rootBox.top + panel.offsetTop;
    this.#layer.style.clipPath = `inset(${MARGIN}px round ${radius}px)`;
    this.#bg.style.left = `${-(left - MARGIN)}px`;
    this.#bg.style.top = `${-(top - MARGIN)}px`;
    const blur = root.dataset.vtBackdrop === 'frosted' ? parseFloat(style.getPropertyValue('--vt-glass-blur')) || 0 : 0;
    this.#blur.setAttribute('stdDeviation', String(Math.round(blur / 2)));
    const bezel = Math.round(Math.min(22, Math.max(10, radius * 0.9)));
    const size = `${Math.round(box.width)}x${Math.round(box.height)}x${Math.round(radius)}`;
    if (size === this.#size) return;
    this.#size = size;
    const map = this.#encoded(size, panel.offsetWidth, panel.offsetHeight, radius, bezel);
    this.#image.setAttribute('width', String(map.width));
    this.#image.setAttribute('height', String(map.height));
    this.#image.setAttribute('href', map.url);
    this.#map.setAttribute('scale', String(Math.round(bezel * 2.2)));
  }

  #encoded(size, width, height, radius, bezel) {
    const kept = MAPS.get(size);
    if (kept) return kept;
    const map = displacementMap(width, height, { radius, bezel, margin: MARGIN });
    const canvas = this.#doc.createElementNS(XHTML, 'canvas');
    canvas.width = map.width;
    canvas.height = map.height;
    canvas.getContext('2d').putImageData(new this.#win.ImageData(map.data, map.width, map.height), 0, 0);
    const encoded = { width: map.width, height: map.height, url: canvas.toDataURL('image/png') };
    if (MAPS.size >= MAX_MAPS) MAPS.delete(MAPS.keys().next().value);
    MAPS.set(size, encoded);
    return encoded;
  }

  // A soft light that follows the pointer over the glass, at most once a frame.
  #pointer(e) {
    if (this.#motion && this.#motion.effective !== 'full') return;
    const x = e.clientX, y = e.clientY;
    if (this.#frame) return;
    this.#frame = this.#win.requestAnimationFrame(() => {
      this.#frame = 0;
      const box = this.#panel.getBoundingClientRect();
      this.#light.style.setProperty('--vt-light', `${Math.round(x - box.left)}px ${Math.round(y - box.top)}px`);
    });
  }

  dispose() {
    for (const u of this.#unsubs) u();
    clearTimeout(this.#pending);
    if (this.#frame) this.#win.cancelAnimationFrame(this.#frame);
    this.#observer?.disconnect();
    this.#attrs?.disconnect();
    this.#panel.removeEventListener('pointermove', this.onMove);
    this.#panel.removeEventListener('pointerleave', this.onLeave);
    this.#win.removeEventListener('resize', this.#onResize);
    this.#panel.parentElement?.removeAttribute('data-vt-lens');
    this.#layer.remove();
    this.#light.remove();
  }
}
