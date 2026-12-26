// The welcome on the first start (issues #205 and #328): a card at the side of a window that works,
// not a wall in front of it. It shows a new user around in a few steps (welcome-steps.mjs), and
// everything they open is put away again. It is loaded only when it is wanted, by vitre.mjs, and
// gone once it is closed.

import { h } from './dom.mjs';
import { softEdges } from './soft-edges.mjs';
import { FloatingWindow } from './floating-window.mjs';
import { TourPages } from './tour-pages.mjs';
import { welcomeSteps } from './welcome-steps.mjs';

const SIZE = { w: 392, h: 600 }, MIN = { w: 300, h: 320 };
const SIDE = 28;

export class Welcome {
  #el; #window; #motion; #steps; #targets; #pages; #onClose;
  #at = -1;
  #leave = null;       // of the step that shows

  // targets: the elements told which side it opens at, as data-vt-welcome, so that the address bar
  // of a start page can make way, and with data-vt-welcome-page the page too.
  // parts: what the steps need, besides root and the pages they show.
  // onClose(): it was closed, and is off the screen.
  constructor({ root, targets, motion, parts, onClose = () => {} }) {
    this.#pages = new TourPages(parts);
    const steps = welcomeSteps({ root, motion, pages: this.#pages, ...parts });
    this.#motion = motion;
    this.#targets = targets;
    this.#steps = steps.map(step => ({ ...step, made: null }));
    this.#onClose = onClose;
    const button = (text, cls, onclick) => h('button', { class: `vt-wl-btn ${cls}`, type: 'button', text, onclick });
    this.dots = h('div', { class: 'vt-wl-dots', 'aria-hidden': 'true' }, ...steps.map(() => h('span')));
    this.title = h('h2', { class: 'vt-wl-title', id: 'vt-wl-title', tabindex: '-1' });
    this.about = h('p', { class: 'vt-wl-about', id: 'vt-wl-about' });
    this.body = h('div', { class: 'vt-wl-body' });
    softEdges(this.body);
    this.back = button('Back', '', () => this.show(this.#beside(-1)));
    this.next = button('Continue', 'vt-wl-main', () => (this.#at < this.#last ? this.show(this.#beside(1)) : this.close()));
    // The last step has what is worth doing even for whoever knows it all.
    this.skip = h('button', { class: 'vt-wl-skip', type: 'button', text: 'Skip the tour', onclick: () => this.show(this.#last) });
    const head = h('div', { class: 'vt-wl-head' }, this.dots, this.skip);
    this.#el = h('div', { class: 'vt-welcome', 'data-beside-page': '', role: 'dialog', 'aria-labelledby': 'vt-wl-title', 'aria-describedby': 'vt-wl-about', hidden: true },
      head, this.title, this.about, this.body, h('div', { class: 'vt-wl-foot' }, this.back, this.next));
    this.#el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    root.append(this.#el);
    // Across from the sidebar and the notch.
    this.side = parts.settings.get('sidebar.side') === 'right' ? 'left' : 'right';
    const place = { set() {}, get: () => {
      const { innerWidth: w, innerHeight: tall } = root.ownerDocument.defaultView;
      return { ...SIZE, x: this.side === 'left' ? SIDE : w - SIZE.w - SIDE, y: (tall - SIZE.h) / 2 };
    } };
    this.#window = new FloatingWindow({ el: this.#el, head, motion, min: MIN, first: SIZE, sizable: false, place });
  }

  get isOpen() { return this.#window.isOpen; }
  get element() { return this.#el; }
  get step() { return this.#at; }
  get #last() { return this.#steps.length - 1; }

  // The next step this way that has anything to show.
  #beside(way) {
    let at = this.#at + way;
    while (at > 0 && at < this.#last && this.#steps[at].fits?.() === false) at += way;
    return at;
  }

  open() {
    if (this.isOpen) return;
    for (const el of this.#targets) { el.dataset.vtWelcome = this.side; el.style.setProperty('--vt-welcome-width', `${SIZE.w + 2 * SIDE}px`); }
    this.#window.open();
    this.show(0);
  }

  // The step with this number, in from the side it is on.
  show(index) {
    const from = Math.sign(index - this.#at) * (this.#at < 0 ? 0 : 24);
    this.#leave?.();
    this.#at = index;
    const step = this.#steps[index];
    step.made ??= step.make();
    this.title.textContent = step.title;
    this.about.textContent = step.about;
    this.body.replaceChildren(step.made.el);
    this.body.scrollTop = 0;
    for (const el of this.#targets) el.toggleAttribute('data-vt-welcome-page', !!step.page);
    this.#leave = step.made.enter();
    [...this.dots.children].forEach((dot, i) => dot.toggleAttribute('data-on', i === index));
    this.back.hidden = index === 0;
    this.skip.hidden = index === this.#last;
    this.next.textContent = step.next ?? 'Continue';
    if (from) this.#motion.play(this.body, [{ opacity: 0, transform: `translateX(${from}px)` }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
    this.title.focus({ preventScroll: true });
  }

  async close() {
    if (!this.isOpen) return;
    this.#leave?.();
    this.#leave = null;
    this.#at = -1;
    if (this.#el.contains(this.#el.ownerDocument.activeElement)) this.#el.ownerDocument.activeElement.blur();
    this.#unmark();
    this.#pages.close();
    await this.#window.close();
    if (!this.isOpen) this.#onClose();       // it can be asked for again on its way out
  }

  #unmark() { for (const el of this.#targets) { delete el.dataset.vtWelcome; delete el.dataset.vtWelcomePage; el.style.removeProperty('--vt-welcome-width'); } }

  dispose() {
    this.#leave?.();
    this.#unmark();
    this.#window.dispose();
    this.#el.remove();
  }
}
