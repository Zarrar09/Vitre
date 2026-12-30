// What other browsers have around every page, all of it at once (issue #354). It is only drawn: a
// touch of the pointer sends each piece off into the notch, and once most are gone the rest follow.

import { h } from '../dom.mjs';

const TABS = 9, BUTTONS = 6, BOOKMARKS = 11, APPS = 7;
const NAGS = ['Sign in to sync!', 'Make me your default', 'Rate your experience'];
const ENOUGH = 0.2;          // of them gone, and the rest go too
const APART_MS = 38;
const COMES_APART_MS = 12;
const FLIGHT = { stiffness: 62, damping: 14 };

const words = part => h('i', { style: { width: `${part}%` } });
const piece = (cls, ...inside) => h('span', { class: `vt-cl-piece ${cls}` }, ...inside);
const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));

export class Clutter {
  #motion; #goal; #left; #all; #onPiece;

  // goal(): the box they go into. onPiece(): one is on its way there.
  constructor({ motion, goal, onPiece = () => {} }) {
    this.#onPiece = onPiece;
    this.#motion = motion;
    this.#goal = goal;
    this.top = h('div', { class: 'vt-cl-top' },
      h('div', { class: 'vt-cl-row' }, ...many(TABS, i => piece('vt-cl-tab', h('b'), words(40 + (i * 17) % 38), h('u'))), piece('vt-cl-round')),
      h('div', { class: 'vt-cl-row' }, ...many(4, () => piece('vt-cl-round')), piece('vt-cl-field', words(34)), ...many(BUTTONS, () => piece('vt-cl-square'))),
      h('div', { class: 'vt-cl-row' }, ...many(BOOKMARKS, i => piece('vt-cl-mark', h('b'), words(46 + (i * 23) % 40)))));
    this.el = h('div', { class: 'vt-clutter', 'data-clear': '', 'aria-hidden': 'true' }, this.top,
      h('div', { class: 'vt-cl-apps' }, ...many(APPS, () => piece('vt-cl-square'))),
      h('div', { class: 'vt-cl-nags' }, ...NAGS.map(text => piece('vt-cl-nag', h('b'), h('span', { text }), h('u')))));
    this.#left = new Set(this.el.querySelectorAll('.vt-cl-piece'));
    this.#all = this.#left.size;
    this.el.addEventListener('pointerover', e => {
      const touched = e.target.closest('.vt-cl-piece');
      if (!touched) return;
      this.#send([touched]);
      if (this.#left.size < this.#all * (1 - ENOUGH)) this.clear();
    });
  }

  get isGone() { return !this.#left.size; }

  // It comes in from the edges, piece by piece, over a window that was clean. All there at once it
  // would look as if another browser had opened (issue #371).
  come() {
    this.el.getBoundingClientRect();        // from where it is while clear
    this.el.removeAttribute('data-clear');
    [...this.#left].forEach((el, i) => this.#motion.play(el, [{ translate: this.top.contains(el) ? '0 -70px' : '70px 0', opacity: 0 }, { translate: '0 0', opacity: 1 }],
      { spring: 'gentle', delay: i * COMES_APART_MS, fill: 'backwards' }));
  }

  clear() { this.#send([...this.#left]); }

  // They are measured before any of them moves, as each that moved would have the window work out
  // where everything is once more.
  #send(pieces) {
    const { x, y, w, h: high } = this.#goal(), win = this.el.ownerDocument.defaultView;
    const ways = pieces.filter(el => this.#left.delete(el)).map(el => {
      const from = el.getBoundingClientRect();
      return [el, x + w / 2 - from.x - from.width / 2, y + high / 2 - from.y - from.height / 2];
    });
    if (!this.#left.size) this.el.setAttribute('data-clear', '');
    ways.forEach(([el, dx, dy], i) => {
      const delay = i * APART_MS;
      win.setTimeout(this.#onPiece, delay);
      el.setAttribute('data-gone', '');
      this.#motion.play(el, [{ translate: '0 0', scale: '1', opacity: 1 }, { opacity: 0.9, offset: 0.6 }, { translate: `${dx}px ${dy}px`, scale: '0.05', opacity: 0 }], { spring: FLIGHT, delay, fill: 'backwards' });
    });
  }
}
