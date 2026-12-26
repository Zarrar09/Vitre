// What the tour says, in a bubble beside the thing it is about: a few words, the keys to press, and
// how far it has come. It goes along with that thing, and its tail points there.

import { h } from '../dom.mjs';
import { icon } from '../icon.mjs';
import { placeGlass } from '../glass-align.mjs';
import { placeBubble } from '../../core/bubble-place.mjs';
import { Follower } from '../../core/follow.mjs';

export class TourBubble {
  #motion;
  #follower = new Follower({ stiffness: 190, damping: 25 });
  #size = { w: 0, h: 0 };
  #sized;
  #side = null;
  #at = '';            // where it was put last

  // onShow(): do it for me. onNext(): on with it. onLeave(): enough.
  constructor({ win, motion, onShow, onNext, onLeave }) {
    this.#motion = motion;
    this.tail = h('span', { class: 'vt-tour-tail vt-glass', 'aria-hidden': 'true' });
    this.title = h('h2', { class: 'vt-tour-title', id: 'vt-tour-title', tabindex: '-1' });
    this.line = h('p', { class: 'vt-tour-line', id: 'vt-tour-line', 'aria-live': 'polite' });
    this.body = h('div', { class: 'vt-tour-body' });
    this.dots = h('div', { class: 'vt-tour-dots', 'aria-hidden': 'true' });
    this.showBtn = h('button', { class: 'vt-tool-btn vt-tour-show', type: 'button', text: 'Show me', onclick: onShow });
    this.nextBtn = h('button', { class: 'vt-tool-btn', type: 'button', onclick: onNext });
    this.leaveBtn = h('button', { class: 'vt-icon-button vt-tour-leave', type: 'button', title: 'Leave the tour', 'aria-label': 'Leave the tour', onclick: onLeave }, icon('close'));
    this.tick = h('span', { class: 'vt-tour-tick', 'aria-hidden': 'true' }, icon('check'));
    this.card = h('div', { class: 'vt-tour-card vt-glass' }, h('div', { class: 'vt-tour-inside' },
      h('div', { class: 'vt-tour-head' }, this.title, this.tick, this.leaveBtn), this.line, this.body,
      h('div', { class: 'vt-tour-foot' }, this.dots, this.showBtn, this.nextBtn)));
    this.el = h('div', { class: 'vt-tour-bubble', role: 'dialog', 'data-beside-page': '', 'aria-labelledby': 'vt-tour-title', 'aria-describedby': 'vt-tour-line' }, this.tail, this.card);
    this.#sized = new win.ResizeObserver(() => { this.#size = { w: this.el.offsetWidth, h: this.el.offsetHeight }; });
    this.#sized.observe(this.el);
  }

  // Asks for the next thing. body: what there is besides the words, or null. next: what the button
  // says that goes on, main: whether that is the thing to do here. at, of: how far it is.
  // side: where it goes if there is room.
  ask({ title, line, body, wide = false, next, main = false, canShow, canLeave, at, of, side = null }) {
    this.#side = side;
    this.title.textContent = title;
    this.say(line);
    this.body.replaceChildren(...(body ? [body] : []));
    this.el.toggleAttribute('data-wide', wide);
    this.el.removeAttribute('data-done');
    this.nextBtn.textContent = next;
    this.nextBtn.classList.toggle('vt-tool-primary', main);
    this.showBtn.hidden = !canShow;
    this.leaveBtn.hidden = !canLeave;
    this.nudge(false);
    if (this.dots.childElementCount !== of) this.dots.replaceChildren(...Array.from({ length: of }, () => h('span')));
    [...this.dots.children].forEach((dot, i) => { dot.toggleAttribute('data-past', i < at); dot.toggleAttribute('data-on', i === at); });
    this.#size = { w: this.el.offsetWidth, h: this.el.offsetHeight };
    this.#motion.play(this.el, [{ opacity: 0.2, scale: '0.94' }, { opacity: 1, scale: '1' }], { spring: 'pop' });
  }

  say(line = '') {
    if (this.line.textContent !== line) this.line.textContent = line;
    this.line.hidden = !line;
  }

  // It was done.
  cheer(line) {
    this.el.setAttribute('data-done', '');
    if (line) this.say(line);
    this.nextBtn.textContent = 'Next';
    this.#motion.play(this.tick, [{ scale: '0.2' }, { scale: '1' }], { spring: 'bouncy' });
  }

  // Somebody may not know how: the way out of that stands out.
  nudge(on) { this.showBtn.toggleAttribute('data-calls', on); }

  focus() { this.title.focus({ preventScroll: true }); }

  // One frame. target: the box it is about, or null. room: the window's size.
  step(target, { room, ms, glides }) {
    if (!this.#size.w) return;
    const { x, y, side, tail } = placeBubble({ target, size: this.#size, room, prefer: this.#side });
    this.#side = side;
    const now = glides ? this.#follower.step({ x, y, tail }, ms) : this.#follower.jump({ x, y, tail });
    const at = `${now.x.toFixed(1)} ${now.y.toFixed(1)} ${now.tail.toFixed(1)} ${side}`;
    if (at === this.#at) return;
    this.#at = at;
    this.el.dataset.side = side ?? 'none';
    Object.assign(this.el.style, { left: `${now.x}px`, top: `${now.y}px` });
    this.el.style.setProperty('--vt-tail', `${now.tail}px`);
    for (const glass of [this.card, this.tail]) placeGlass(glass);
  }

  dispose() { this.#sized.disconnect(); }
}
