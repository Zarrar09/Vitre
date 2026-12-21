// The launcher's dial opens like water (issue #165): drops leave the pointer ahead of a larger
// one, which catches up with them and becomes the disc that the glass takes over from.
//
// Shapes run together with an SVG filter: blur them, then raise the contrast of the edge. It is
// on a layer of plain circles that is no larger than the dial and is there only while they move.
// With the setting off, or motion reduced, none of it is made.

import { h } from './dom.mjs';

const SVG = 'http://www.w3.org/2000/svg';
const AROUND_PX = 30;      // room for the drops to overshoot
const TAKE_OVER_MS = 90;   // the glass and its tabs come in, so that nobody waits for water
const STAY_MS = 150;       // after that, until the water goes
let made = 0;

export class Droplet {
  #settings; #motion; #host;
  #filter = `vt-goo-${++made}`;
  #defs = null;
  #layer = null;

  // host(): the element the water goes into, under the dial.
  constructor({ settings, motion, host }) {
    this.#settings = settings;
    this.#motion = motion;
    this.#host = host;
  }

  // Starts the drops for a dial (dialLayout). Returns after how many milliseconds the dial itself
  // should come in, which is 0 when there is no water.
  splash({ center, size, radii, items }) {
    this.stop();
    if (!this.#settings.get('launcher.droplet') || this.#motion.effective !== 'full') return 0;
    const far = radii.at(-1), half = size + AROUND_PX;
    const layer = this.#layer = h('div', { class: 'vt-goo', 'aria-hidden': 'true', style: {
      left: `${center.x - half}px`, top: `${center.y - half}px`, width: `${half * 2}px`, height: `${half * 2}px`, filter: `url(#${this.#filter})` } });
    const drop = (width, x, y, from, options) => {
      const el = h('div', { class: 'vt-goo-drop', style: { width: `${width}px`, height: `${width}px`, margin: `${-width / 2}px` } });
      layer.append(el);
      this.#motion.animate(el, [{ transform: `translate(0px, 0px) scale(${from})` }, { transform: `translate(${x}px, ${y}px) scale(1)` }], { fill: 'both', ...options });
    };
    drop(size * 2, 0, 0, 0.1, { spring: 'snappy' });
    const outer = items.filter(it => it.ring === radii.length - 1);
    for (const it of outer) drop((size - far) * 2, it.x, it.y, 0.35, { spring: 'droplet', speed: 1.4 });
    this.#host().prepend(this.#makeFilter(), layer);

    this.#motion.animate(layer, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy', delay: TAKE_OVER_MS + STAY_MS, fill: 'forwards' })
      .then(() => { if (this.#layer === layer) this.stop(); });
    return TAKE_OVER_MS;
  }

  stop() {
    this.#layer?.remove();
    this.#layer = null;
  }

  dispose() {
    this.stop();
    this.#defs?.remove();
  }

  #makeFilter() {
    if (this.#defs) return this.#defs;
    const svg = this.#host().ownerDocument.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'vt-goo-defs');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `<defs><filter id="${this.#filter}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation="9"/>
      <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"/>
    </filter></defs>`;
    return this.#defs = svg;
  }
}
