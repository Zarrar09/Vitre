// A window of Vitre's own that stays over the page while that is used (the pad, issue #112). It
// is moved by its head and sized from its edges and corners, stays inside the browser's window,
// opens where it was left, and goes only when it is closed. A panel that goes away on a press
// beside it is a FloatingPanel (floating-panel.mjs) instead.

import { h } from './dom.mjs';
import { fitBox, pullBox } from '../core/window-box.mjs';
import { placeGlass } from './glass-align.mjs';

const EDGES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'];

export class FloatingWindow {
  #el; #motion; #min; #first; #place; #onMove;
  #box = null;
  #drag = null;             // { x, y, box, edge } from a press until it is let go
  #leaving = null;          // the animation of it going away
  #onResize = () => this.#put(this.#box);

  // el: the window, already in the root and hidden. head: what it is moved by.
  // min, first: { w, h }, its smallest size and the one it has at first, at the right.
  // place: { get(), set(box) }, where it was left.
  // onMove(box | null): told where it is, and that it is gone.
  constructor({ el, head, motion, min, first, place, onMove = () => {} }) {
    this.#el = el;
    this.#motion = motion;
    this.#min = min;
    this.#first = first;
    this.#place = place;
    this.#onMove = onMove;
    el.classList.add('vt-window', 'vt-glass');
    el.append(...EDGES.map(edge => h('div', { class: 'vt-window-edge', 'data-edge': edge })));
    head.classList.add('vt-window-head');
    el.addEventListener('pointerdown', e => {
      const { edge } = e.target.dataset;
      if (e.button || !(edge || (head.contains(e.target) && !e.target.closest('button, input')))) return;
      e.preventDefault();
      e.target.setPointerCapture(e.pointerId);
      this.#drag = { x: e.clientX, y: e.clientY, box: this.#box, edge };
    });
    el.addEventListener('pointermove', e => this.#pull(e));
    for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, () => this.#drop());
  }

  get isOpen() { return !!this.#box; }
  get #room() { const { innerWidth: w, innerHeight: h } = this.#el.ownerDocument.defaultView; return { w, h }; }

  // from: the element it grows out of, or null.
  open(from = null) {
    this.#leaving?.cancel();
    this.#leaving = null;
    const room = this.#room;
    this.#el.hidden = false;
    this.#put(this.#place.get() ?? { ...this.#first, x: room.w - this.#first.w - 28, y: (room.h - this.#first.h) / 2 });
    this.#el.ownerDocument.defaultView.addEventListener('resize', this.#onResize);
    const box = from?.getBoundingClientRect(), { x, y } = this.#box;
    this.#el.style.transformOrigin = box ? `${Math.round(box.left + box.width / 2 - x)}px ${Math.round(box.top + box.height / 2 - y)}px` : '';
    this.#motion.play(this.#el, [{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
  }

  // Resolves once it is off the screen.
  async close() {
    if (!this.isOpen) return;
    this.#drop();
    this.#box = null;
    this.#el.ownerDocument.defaultView.removeEventListener('resize', this.#onResize);
    this.#onMove(null);
    const leaving = this.#leaving = this.#motion.play(this.#el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.9)' }], { spring: 'snappy', speed: 1.8 });
    await leaving?.finished.catch(() => {});
    if (this.isOpen) return;   // asked for again meanwhile
    this.#leaving = null;
    this.#el.hidden = true;
  }

  #pull(e) {
    if (!this.#drag) return;
    const { x, y, box, edge } = this.#drag, dx = e.clientX - x, dy = e.clientY - y;
    this.#put(edge ? pullBox(box, edge, dx, dy, this.#room, this.#min) : { ...box, x: box.x + dx, y: box.y + dy });
  }

  #drop() {
    if (!this.#drag) return;
    this.#drag = null;
    this.#place.set(this.#box);
  }

  #put(box) {
    const { x, y, w, h: tall } = this.#box = fitBox(box, this.#room, this.#min);
    Object.assign(this.#el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${tall}px` });
    placeGlass(this.#el);
    this.#onMove(this.#box);
  }

  dispose() {
    this.#leaving?.cancel();
    this.#el.ownerDocument.defaultView.removeEventListener('resize', this.#onResize);
  }
}
