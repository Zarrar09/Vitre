// A glass pill at the foot of the window that says what was just taken away and offers it
// back. It goes by itself, but not while the pointer or the keyboard is on it.

import { h } from './dom.mjs';

const STAYS_MS = 7000;

export class UndoPill {
  #motion; #undo = null; #timer = 0;

  constructor({ root, motion }) {
    this.#motion = motion;
    this.textEl = h('span', { class: 'vt-undo-text' });
    this.button = h('button', { class: 'vt-undo-action', type: 'button', text: 'Undo', onclick: () => this.#take() });
    this.el = h('div', { class: 'vt-undo vt-glass', role: 'status', hidden: true }, this.textEl, this.button);
    root.append(this.el);
  }

  get isOpen() { return !this.el.hidden; }

  // undo: called once, if the person asks for it back.
  show(text, undo) {
    this.#undo = undo;
    this.textEl.textContent = text;
    this.el.hidden = false;
    this.#motion.animate(this.el, [{ opacity: 0, translate: '-50% 16px' }, { opacity: 1, translate: '-50% 0' }], { spring: 'snappy' });
    this.#wait();
  }

  hide() {
    clearTimeout(this.#timer);
    this.#undo = null;
    this.el.hidden = true;
  }

  #wait() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => { if (this.el.matches(':hover, :focus-within')) this.#wait(); else this.hide(); }, STAYS_MS);
  }

  #take() {
    const undo = this.#undo;
    this.hide();
    undo?.();
  }

  dispose() { this.hide(); this.el.remove(); }
}
