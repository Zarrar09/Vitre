// A small glass notice in the bottom right corner: a newer Vitre release (issue #44), or what an
// extension waits for (issue #279). It never takes the focus and never blocks the page. When there
// is more than one thing to say, the next is said once the first is out of the way.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

export class Notice {
  #waiting = new Map();   // id -> { text, action, run, later }

  constructor({ root }) {
    this.text = h('span', { class: 'vt-notice-text' });
    this.action = h('button', { class: 'vt-notice-action', type: 'button', onclick: () => this.#done(({ run }) => run()) });
    this.close = h('button', { class: 'vt-icon-button', type: 'button', title: 'Later', 'aria-label': 'Later', onclick: () => this.#done(({ later }) => later?.()) }, icon('close'));
    this.el = h('div', { class: 'vt-notice vt-glass', role: 'status', 'aria-live': 'polite', hidden: true }, this.text, this.action, this.close);
    root.append(this.el);
  }

  get isOpen() { return !this.el.hidden; }

  // text: what it says. action: the word on the button, which does run(). later(): it was closed.
  show(id, { text, action, run, later = null }) {
    this.#waiting.set(id, { text, action, run, later });
    this.#draw();
  }

  hide(id) { if (this.#waiting.delete(id)) this.#draw(); }

  // Of those whose id starts so, only these still hold.
  keep(start, ids) {
    for (const id of [...this.#waiting.keys()]) if (id.startsWith(start) && !ids.includes(id)) this.hide(id);
  }

  #done(then) {
    const [[id, notice]] = this.#waiting;
    this.hide(id);
    then(notice);
  }

  #draw() {
    const [first] = this.#waiting.values();
    this.el.hidden = !first;
    if (!first) return;
    this.text.textContent = first.text;
    this.action.textContent = first.action;
  }

  dispose() { this.el.remove(); }
}
