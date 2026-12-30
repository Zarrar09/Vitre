// A drawn pointer that makes the move someone is asked for (core/tour-gestures.mjs), over and over.
// The real one is never touched: this one starts out from it, and keeps out of its way. It does not
// pass over what the bubble says.

import { drawn, h } from '../dom.mjs';
import { clearStart } from '../../core/bubble-place.mjs';
import { GESTURES } from '../../core/tour-gestures.mjs';

// Its tip is where it points.
const ARROW = 'M5 2.5v16.4c0 .9 1.1 1.3 1.7.7l3.7-3.9 2.5 5.7c.2.5.8.7 1.3.5l1.9-.8c.5-.2.7-.8.5-1.3L14 14.2h5.5c.9 0 1.3-1.1.7-1.7L6.7 1.8C6 1.2 5 1.6 5 2.5Z';
const BETWEEN_MS = 1000;     // from one round to the next
const STILL_MS = 1100;       // the real pointer has to rest this long
const INK = 60;              // points of what it draws

export class TourPointer {
  #gesture = null;
  #act = null;
  #from = null;
  #since = 0;
  #rounds = 0;
  #ink = [];

  constructor() {
    this.arrow = h('span', { class: 'vt-tour-pointer' }, drawn(ARROW, '0 0 24 24'), h('i'));
    this.inkEl = drawn('');
    this.inkEl.setAttribute('class', 'vt-tour-ink');
    this.el = h('div', { class: 'vt-tour-hand', 'aria-hidden': 'true' }, this.inkEl, this.arrow);
  }

  // name: which gesture, or null for none. act(): called once, when the move has done it.
  play(name, act = null) {
    this.#gesture = GESTURES[name] ?? null;
    this.#act = act;
    this.#from = null;
    this.#rounds = 0;
  }

  // One frame. target: the box it is about, or null. real: { x, y, at }, the real pointer and when it
  // moved last. moves: whether anything may move; else it only points at it. bubble: its box, or null.
  // room: the window's size.
  step(target, { now, real, moves, bubble, room }) {
    const own = this.#gesture;
    // It shows it once in any case; after that only to someone who waits.
    if (!own || !target || (this.#rounds > 0 && now - real.at < STILL_MS)) { this.#see(0); this.#from = null; return; }
    const middle = { x: target.x + target.w / 2, y: target.y + target.h / 2 };
    if (!moves) { this.#put({ ...middle, seen: 1, down: false }); this.#acts(); return; }
    if (!this.#from) { this.#from = clearStart(middle, { from: { x: real.x, y: real.y }, bubble, room }); this.#since = now; }
    const part = (now - this.#since) / own.ms;
    if (part >= own.acts) this.#acts();
    if (part < 1) { this.#put(own.at(Math.max(0, part), { target, from: this.#from }), own.inks); return; }
    this.#see(0);
    if (now - this.#since > own.ms + BETWEEN_MS) { this.#rounds++; this.#from = null; }
  }

  #acts() { const act = this.#act; this.#act = null; act?.(); }

  #see(opacity) {
    this.arrow.style.opacity = opacity;
    if (this.#ink.length) { this.#ink = []; this.#draw(); }
  }

  #put({ x, y, down, seen }, inks) {
    this.arrow.style.opacity = seen;
    this.arrow.style.transform = `translate(${x}px, ${y}px)`;
    this.arrow.toggleAttribute('data-down', down);
    this.inkEl.style.opacity = seen;
    if (!inks || !down) return;
    this.#ink = [...this.#ink.slice(-INK), `${x.toFixed(1)} ${y.toFixed(1)}`];
    this.#draw();
  }

  #draw() { this.inkEl.firstChild.setAttribute('d', this.#ink.length ? `M${this.#ink.join('L')}` : ''); }
}
