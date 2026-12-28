// A small glass notice in the bottom right corner: a newer Vitre (issues #44 and #381), or what an
// extension waits for (issue #279). It never takes the focus and never blocks the page. When there
// is more than one thing to say, the next is said once the first is out of the way.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

export class Notice {
  #waiting = new Map();   // id -> { text, action, run, later, part }

  constructor({ root }) {
    this.text = h('span', { class: 'vt-notice-text' });
    this.action = h('button', { class: 'vt-notice-action', type: 'button', onclick: () => this.#done(({ run }) => run()) });
    this.close = h('button', { class: 'vt-icon-button', type: 'button', title: 'Later', 'aria-label': 'Later', onclick: () => this.#done(({ later }) => later?.()) }, icon('close'));
    this.bar = h('span', { class: 'vt-notice-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, hidden: true });
    this.el = h('div', { class: 'vt-notice vt-glass', role: 'status', 'aria-live': 'polite', hidden: true }, this.text, this.action, this.close, this.bar);
    root.append(this.el);
  }

  get isOpen() { return !this.el.hidden; }

  // text: what it says. action: the word on the button, which does run(). later(): it was closed.
  // part: how much of something that goes on is done, 0 to 1. The same id again changes what it says.
  show(id, { text, action, run, later = null, part = null }) {
    this.#waiting.set(id, { text, action, run, later, part });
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
    // Only what is new is written, or a screen reader would say it again with every percent.
    if (this.text.textContent !== first.text) this.text.textContent = first.text;
    if (this.action.textContent !== first.action) this.action.textContent = first.action;
    this.bar.hidden = first.part === null;
    if (first.part === null) return;
    this.bar.style.setProperty('--vt-part', first.part);
    this.bar.setAttribute('aria-valuenow', Math.floor(first.part * 100));
  }

  dispose() { this.el.remove(); }
}
