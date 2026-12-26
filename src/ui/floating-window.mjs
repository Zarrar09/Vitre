// A window of Vitre's own that stays over the page while that is used (the pad, issue #112). It
// is moved by its head and sized from its edges and corners, stays inside the browser's window,
// opens where it was left, and goes only when it is closed. A panel that goes away on a press
// beside it is a FloatingPanel (floating-panel.mjs) instead.

import { h } from './dom.mjs';
import { fitBox, pullBox } from '../core/window-box.mjs';
import { placeGlass } from './glass-align.mjs';
import { Leaving } from './leaving.mjs';

const EDGES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'];

export class FloatingWindow {
  #el; #motion; #min; #first; #place; #leaving;
  #box = null;
  #drag = null;             // { x, y, box, edge } from a press until it is let go
  #refit = () => this.#put(this.#box);   // the room it is in changed
  #barWatch = null;

  // el: the window, already in the root and hidden. head: what it is moved by.
  // min, first: { w, h }, its smallest size and the one it has at first, at the right.
  // sizable: whether it can be sized from its edges.
  // place: { get(), set(box) }, where it was left.
  constructor({ el, head, motion, min, first, sizable = true, place }) {
    this.#el = el;
    this.#motion = motion;
    this.#min = min;
    this.#first = first;
    this.#place = place;
    this.#leaving = new Leaving(el, motion);
    el.classList.add('vt-window', 'vt-glass');
    if (sizable) el.append(...EDGES.map(edge => h('div', { class: 'vt-window-edge', 'data-edge': edge })));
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
  get #room() {
    const win = this.#el.ownerDocument.defaultView;
    const style = win.getComputedStyle(this.#el), taken = what => parseFloat(style.getPropertyValue(`--vt-${what}-taken`)) || 0;
    return { w: win.innerWidth, h: win.innerHeight, top: taken('top'), corner: { w: taken('corner-w'), h: taken('corner-h') } };
  }

  // from: the element it grows out of, or null.
  open(from = null) {
    this.#leaving.stop();
    const room = this.#room;
    this.#el.hidden = false;
    this.#put(this.#place.get() ?? { ...this.#first, x: room.w - this.#first.w - 28, y: (room.h - this.#first.h) / 2 });
    this.#watchRoom();
    const box = from?.getBoundingClientRect(), { x, y } = this.#box;
    this.#el.style.transformOrigin = box ? `${Math.round(box.left + box.width / 2 - x)}px ${Math.round(box.top + box.height / 2 - y)}px` : '';
    this.#motion.play(this.#el, [{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
  }

  // The window gets another size, or the top bar comes or goes (issue #321).
  #watchRoom() {
    const win = this.#el.ownerDocument.defaultView;
    this.#leaveRoom();
    win.addEventListener('resize', this.#refit);
    this.#barWatch = new win.MutationObserver(this.#refit);
    this.#barWatch.observe(this.#el.parentElement, { attributes: true, attributeFilter: ['data-vt-topbar'] });
  }

  #leaveRoom() {
    this.#el.ownerDocument.defaultView.removeEventListener('resize', this.#refit);
    this.#barWatch?.disconnect();
  }

  // Resolves once it is off the screen, or open again.
  async close() {
    if (!this.isOpen) return;
    this.#drop();
    this.#box = null;
    this.#leaveRoom();
    await this.#leaving.start();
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
  }

  dispose() {
    this.#leaving.stop();
    this.#leaveRoom();
  }
}
