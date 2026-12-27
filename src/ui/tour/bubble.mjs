// What the tour says, in a bubble beside the thing it is about: what that is for, what to do now with
// the keys for it, and how far it has come. Once it was done it says a little more, for as long as
// that takes to read. It goes along with its thing, and its tail points there.

import { h } from '../dom.mjs';
import { icon } from '../icon.mjs';
import { placeGlass } from '../glass-align.mjs';
import { placeBubble } from '../../core/bubble-place.mjs';
import { Follower } from '../../core/follow.mjs';

const COMES = [{ opacity: 0, scale: '0.8' }, { opacity: 1, scale: '1' }], GOES = [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.94' }];

export class TourBubble {
  #motion;
  #follower = new Follower({ stiffness: 190, damping: 25 });
  #size = { w: 0, h: 0 };
  #sized;
  #side = null;
  #isNew = true;       // it is not on its way from anywhere
  #at = '';            // where it was put last

  // onShow(): do it for me. onNext(): on with it. onLeave(): enough.
  constructor({ win, motion, onShow, onNext, onLeave }) {
    this.#motion = motion;
    this.tail = h('span', { class: 'vt-tour-tail vt-glass', 'aria-hidden': 'true' });
    this.title = h('h2', { class: 'vt-tour-title', id: 'vt-tour-title', tabindex: '-1' });
    this.line = h('p', { class: 'vt-tour-line', id: 'vt-tour-line', 'aria-live': 'polite' });
    this.task = h('p', { class: 'vt-tour-task', id: 'vt-tour-task' });
    this.body = h('div', { class: 'vt-tour-body' });
    this.points = h('ul', { class: 'vt-tour-points' });
    this.dots = h('div', { class: 'vt-tour-dots', 'aria-hidden': 'true' });
    this.showBtn = h('button', { class: 'vt-tool-btn vt-tour-show', type: 'button', text: 'Show me', onclick: onShow });
    this.nextBtn = h('button', { class: 'vt-tool-btn vt-tour-next', type: 'button', onclick: onNext });
    this.leaveBtn = h('button', { class: 'vt-icon-button vt-tour-leave', type: 'button', title: 'Leave the tour', 'aria-label': 'Leave the tour', onclick: onLeave }, icon('close'));
    this.tick = h('span', { class: 'vt-tour-tick', 'aria-hidden': 'true' }, icon('check'));
    this.card = h('div', { class: 'vt-tour-card vt-glass' }, h('div', { class: 'vt-tour-inside' },
      h('div', { class: 'vt-tour-head' }, this.title, this.tick, this.leaveBtn), this.line, this.task, this.body, this.points,
      h('div', { class: 'vt-tour-foot' }, this.dots, this.showBtn, this.nextBtn)));
    this.el = h('div', { class: 'vt-tour-bubble', 'data-away': '', role: 'dialog', 'data-beside-page': '', 'aria-labelledby': 'vt-tour-title', 'aria-describedby': 'vt-tour-line vt-tour-task' }, this.tail, this.card);
    // A key that is still held from what it was for does not press what comes next.
    this.el.addEventListener('keydown', e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); });
    this.#sized = new win.ResizeObserver(() => { this.#size = { w: this.el.offsetWidth, h: this.el.offsetHeight }; });
    this.#sized.observe(this.el);
  }

  // Asks for the next thing. line: what it is for. task: what to do, sign: the icon to look for. body:
  // what there is besides the words, or null. next: what the button says that goes on, main: whether
  // that is the thing to do here. at, of: how far it is. side: where it goes if there is room.
  ask({ title, line, task = '', sign = null, body, wide = false, next, main = false, canShow, canLeave, at, of, side = null }) {
    this.#side = side;
    this.#isNew = true;
    this.title.textContent = title;
    this.task.replaceChildren(...(sign ? [h('span', { class: 'vt-tour-sign', 'aria-hidden': 'true' }, icon(sign))] : []));
    this.say({ line, task });
    this.body.replaceChildren(...(body ? [body] : []));
    this.points.replaceChildren();
    this.el.toggleAttribute('data-wide', wide);
    this.el.removeAttribute('data-done');
    this.nextBtn.textContent = next;
    this.nextBtn.classList.toggle('vt-tool-primary', main);
    this.rests(0);
    this.showBtn.hidden = !canShow;
    this.leaveBtn.hidden = !canLeave;
    this.nudge(false);
    if (this.dots.childElementCount !== of) this.dots.replaceChildren(...Array.from({ length: of }, () => h('span')));
    [...this.dots.children].forEach((dot, i) => { dot.toggleAttribute('data-past', i < at); dot.toggleAttribute('data-on', i === at); });
    this.el.removeAttribute('data-away');
    this.#size = { w: this.el.offsetWidth, h: this.el.offsetHeight };
    this.#motion.play(this.el, COMES, { spring: 'pop' });
  }

  // Off the screen until the next thing is asked for.
  leave() {
    if (this.el.hasAttribute('data-away')) return;
    this.el.setAttribute('data-away', '');
    this.#motion.play(this.el, GOES, { spring: 'snappy' });
  }

  say({ line = '', task = '' }) {
    if (this.line.textContent !== line) this.line.textContent = line;
    this.line.hidden = !line;
    const words = this.task.lastChild;
    if (words?.nodeType === 3) { if (words.data !== task) words.data = task; } else this.task.append(task);
    this.task.hidden = !task;
  }

  // It was done. points: [icon, words] of what else there is to it.
  cheer(line, points = []) {
    this.el.setAttribute('data-done', '');
    if (line) this.say({ line });
    this.points.replaceChildren(...points.map(([sign, text]) => h('li', {}, icon(sign), h('span', { text }))));
    this.nextBtn.textContent = 'Next';
    this.nextBtn.classList.toggle('vt-tool-primary', !!line);
    if (this.el.contains(this.el.ownerDocument.activeElement)) this.nextBtn.focus({ preventScroll: true, focusVisible: false });
    this.#motion.play(this.tick, [{ scale: '0.2' }, { scale: '1' }], { spring: 'bouncy' });
  }

  // How much of the time to read is over, 0 to 1, which fills the button that goes on.
  rests(part) { this.nextBtn.style.setProperty('--vt-part', part.toFixed(3)); }

  // Whether it is being shown how: no need to ask for that again.
  set shows(on) { this.el.toggleAttribute('data-shows', on); }

  // Somebody may not know how: the way out of that stands out.
  nudge(on) { this.showBtn.toggleAttribute('data-calls', on); }

  focus() { this.title.focus({ preventScroll: true }); }

  // One frame. target: the box it is about, or null. room: the window's size. area: the part of the
  // window it is in the middle of without a target, where that is not all of it.
  step(target, { room, area, ms, glides }) {
    if (!this.#size.w) return;
    const { x, y, side, tail } = placeBubble({ target, size: this.#size, room, area, prefer: this.#side });
    this.#side = side;
    const now = glides && !this.#isNew ? this.#follower.step({ x, y, tail }, ms) : this.#follower.jump({ x, y, tail });
    this.#isNew = false;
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
