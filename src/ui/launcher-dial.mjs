// The launcher as a round dial around the pointer: the tabs on evenly filled rings. Moving away
// from the centre picks by direction, so no tab has to be hit exactly. Two sizes: the circle has
// the chosen tab's name in its middle, and the ring is as small as it can be, with the name under
// it.

import { dialLayout, dialAim, itemTowards } from '../core/layout.mjs';

const TAU = Math.PI * 2;
const MOST = 24;           // tabs, before the dial is too large to be quick
const STILL_PX = 30;       // this close to the centre the pointer aims at nothing yet
const ARROWS = { ArrowRight: { x: 1, y: 0 }, ArrowLeft: { x: -1, y: 0 }, ArrowDown: { x: 0, y: 1 }, ArrowUp: { x: 0, y: -1 } };

// In CSS pixels, with launcher.css: circle tiles are 46 wide and ring tiles 36.
export const DIALS = {
  circle: { radius: 104, spacing: 60, gap: 62, single: 14, edge: 36 },
  ring: { radius: 62, spacing: 45, gap: 45, single: 10, edge: 28 },
};

export class DialLook {
  #parts; #motion; #droplet; #size;
  #layout = null;
  #angle = 0;              // of the marker, not wrapped round, so that it takes the short way

  // parts: the launcher's elements. droplet: see droplet.mjs, or null.
  constructor(parts, { motion, droplet = null, size }) {
    this.#parts = parts;
    this.#motion = motion;
    this.#droplet = droplet;
    this.#size = size;
  }

  get most() { return MOST; }
  get layout() { return this.#layout; }

  place(items, { origin, viewport, opening }) {
    const L = this.#layout = dialLayout({ ...this.#size, count: items.length, anchor: origin, viewport, at: opening ? null : this.#layout });
    const { panel, below } = this.#parts;
    Object.assign(panel.style, { left: `${L.center.x - L.size}px`, top: `${L.center.y - L.size}px`, width: `${L.size * 2}px`, height: `${L.size * 2}px` });
    panel.style.setProperty('--vt-ln-plate', `${(L.radii[0] - this.#size.edge) * 2}px`);
    Object.assign(below.style, { left: `${L.center.x}px`, top: `${L.center.y + L.size + 12}px` });
    items.forEach((el, i) => { el.style.transform = `translate(${L.items[i].x}px, ${L.items[i].y}px)`; });
  }

  // The marker goes round the dial and not across it: both ends of its transform are written as
  // a turn and a distance, and the browser goes from one to the other.
  highlight(_el, i) {
    const { angle, ring } = this.#layout.items[i];
    this.#angle += ((angle - this.#angle) % TAU + TAU * 1.5) % TAU - Math.PI;
    this.#parts.spot.style.transform = `rotate(${this.#angle}rad) translateX(${this.#layout.radii[ring]}px) rotate(${-this.#angle}rad)`;
  }

  key(name, i) { return ARROWS[name] ? itemTowards(this.#layout.items, i, ARROWS[name]) ?? i : null; }

  // x, y: in the launcher.
  aim(x, y) {
    const { center } = this.#layout;
    const dx = x - center.x, dy = y - center.y;
    return Math.hypot(dx, dy) < STILL_PX ? -1 : dialAim(this.#layout, dx, dy);
  }

  enter(items) {
    const { panel, below } = this.#parts;
    const wait = this.#droplet?.splash(this.#layout) ?? 0;
    const later = { fill: 'backwards', delay: wait };
    this.#motion.animate(panel, [{ opacity: 0, transform: `scale(${wait ? 0.9 : 0.6})` }, { opacity: 1, transform: 'none' }], { spring: 'pop', ...later });
    this.#motion.animate(below, [{ opacity: 0 }, { opacity: 1 }], { spring: 'gentle', ...later });
    // The tabs spread out from around the middle, one after the other.
    const each = Math.min(10, 120 / items.length);
    items.forEach((el, i) => {
      const { transform } = el.style, { x, y } = this.#layout.items[i];
      this.#motion.animate(el, [{ opacity: 0, transform: `translate(${x * 0.6}px, ${y * 0.6}px) scale(0.5)` }, { opacity: 1, transform: `${transform} scale(1)` }], { spring: 'pop', fill: 'backwards', delay: wait + i * each });
    });
  }

  leave() {
    this.#droplet?.stop();
    const { panel, below } = this.#parts;
    this.#motion.animate(below, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy', speed: 2, fill: 'forwards' });
    return this.#motion.animate(panel, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.7)' }], { spring: 'snappy', speed: 1.6, fill: 'forwards' });
  }
}
