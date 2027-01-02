// What the tour says, in a bubble beside the thing it is about: what that is for, what to do now with
// the keys for it, and how far it has come. Once it was done it says a little more, for as long as
// that takes to read. It goes along with its thing, and its tail points there. From one thing to the
// next it is the same pane of glass that goes there and takes the size of what it says (issue #390).

import { h, setHidden } from '../dom.mjs';
import { icon } from '../icon.mjs';
import { placeGlass } from '../glass-align.mjs';
import { placeBubble } from '../../core/bubble-place.mjs';
import { Follower } from '../../core/follow.mjs';

const COMES = [{ opacity: 0, scale: '0.8' }, { opacity: 1, scale: '1' }];
const LINE_COMES = [{ opacity: 0, translate: '0 9px' }, { opacity: 1, translate: '0 0' }], APART_MS = 45;
const TRAVELS = 26;       // further than this from its place, its tail points at nothing yet
const LETS_GO_MS = 700;   // a press this soon was meant for the button that was there before

export class TourBubble {
  #win; #motion;
  #follower = new Follower({ stiffness: 170, damping: 24 });
  #size = { w: 0, h: 0 };
  #sized;
  #side = null;
  #isNew = true;       // it is not on its way from anywhere
  #at = '';            // where it was put last
  #askedAt = 0;

  // sound: the button for that. onShow(): do it for me. onNext(): on with it. onLeave(): enough.
  constructor({ win, motion, sound, onShow, onNext, onLeave }) {
    this.#win = win;
    this.#motion = motion;
    this.tail = h('span', { class: 'vt-tour-tail vt-glass', 'aria-hidden': 'true' });
    this.title = h('h2', { class: 'vt-tour-title', id: 'vt-tour-title', tabindex: '-1' });
    this.line = h('p', { class: 'vt-tour-line', id: 'vt-tour-line', 'aria-live': 'polite' });
    this.task = h('p', { class: 'vt-tour-task', id: 'vt-tour-task' });
    this.body = h('div', { class: 'vt-tour-body' });
    this.points = h('ul', { class: 'vt-tour-points' });
    this.way = h('div', { class: 'vt-tour-way', role: 'progressbar', 'aria-label': 'The tour', 'aria-valuemin': '0' }, h('b'), h('i'));
    this.showBtn = h('button', { class: 'vt-tool-btn vt-tour-show', type: 'button', text: 'Show me', onclick: onShow });
    this.nextBtn = h('button', { class: 'vt-tool-btn vt-tour-next', type: 'button', onclick: () => { if (!this.#isHasty) onNext(); } });
    this.leaveBtn = h('button', { class: 'vt-icon-button vt-tour-leave', type: 'button', title: 'Leave the tour', 'aria-label': 'Leave the tour', onclick: onLeave }, icon('close'));
    this.tick = h('span', { class: 'vt-tour-tick', 'aria-hidden': 'true' }, icon('check'));
    this.inside = h('div', { class: 'vt-tour-inside' },
      h('div', { class: 'vt-tour-head' }, this.title, this.tick, sound, this.leaveBtn), this.line, this.task, this.body, this.points,
      h('div', { class: 'vt-tour-foot' }, this.way, this.showBtn, this.nextBtn));
    this.card = h('div', { class: 'vt-tour-card vt-glass' }, this.inside);
    this.el = h('div', { class: 'vt-tour-bubble', 'data-away': '', role: 'dialog', 'data-beside-page': '', 'aria-labelledby': 'vt-tour-title', 'aria-describedby': 'vt-tour-line vt-tour-task' }, this.tail, this.card);
    // A key that is still held from what it was for does not press what comes next.
    this.el.addEventListener('keydown', e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); });
    this.#sized = new win.ResizeObserver(() => this.#measure());
    this.#sized.observe(this.inside);
  }

  // Its box as it is now, or null while it is not there.
  get box() { return this.#isNew ? null : this.#follower.at; }

  // Next was where Skip is now, and somebody pressed a moment too late.
  get #isHasty() { return !this.el.hasAttribute('data-done') && !this.nextBtn.classList.contains('vt-tool-primary') && this.#win.performance.now() - this.#askedAt < LETS_GO_MS; }

  #measure() { this.#size = { w: this.inside.offsetWidth, h: this.inside.offsetHeight }; }

  // Asks for the next thing. line: what it is for. task: what to do, sign: the icon to look for. body:
  // what there is besides the words, or null. next: what the button says that goes on, main: whether
  // that is the thing to do here. at, of: how far it is. side: where it goes if there is room.
  ask({ title, line, task = '', sign = null, body, wide = false, next, main = false, canShow, canLeave, at, of, side = null }) {
    this.#side = side;
    this.#askedAt = this.#win.performance.now();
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
    this.way.style.setProperty('--vt-way', ((at + 1) / of).toFixed(3));
    this.way.setAttribute('aria-valuemax', of);
    this.way.setAttribute('aria-valuenow', at + 1);
    this.el.removeAttribute('data-away');
    this.#measure();
    if (this.#isNew) this.#motion.play(this.el, COMES, { spring: 'pop' });
    [...this.inside.children].forEach((el, i) => this.#motion.play(el, LINE_COMES, { spring: 'snappy', delay: (this.#isNew ? 0 : 90) + i * APART_MS, fill: 'backwards' }));
  }

  // What it says is over. The glass stays where it is until the next thing is asked for.
  leave() { this.el.setAttribute('data-away', ''); }

  // It goes altogether, and comes from nowhere the next time.
  hide() {
    this.leave();
    this.#isNew = true;
    this.#at = '';
  }

  // Called in every frame, so it writes only what is another than before.
  say({ line = '', task = '' }) {
    if (this.line.textContent !== line) this.line.textContent = line;
    setHidden(this.line, !line);
    const words = this.task.lastChild;
    if (words?.nodeType === 3) { if (words.data !== task) words.data = task; } else this.task.append(task);
    setHidden(this.task, !task);
  }

  // It was done. points: [icon, words] of what else there is to it.
  cheer(line, points = []) {
    this.el.setAttribute('data-done', '');
    if (line) this.say({ line });
    this.points.replaceChildren(...points.map(([sign, text]) => h('li', {}, icon(sign), h('span', { text }))));
    this.nextBtn.textContent = 'Next';
    this.nextBtn.classList.toggle('vt-tool-primary', !!line);
    if (this.el.contains(this.el.ownerDocument.activeElement)) this.nextBtn.focus({ preventScroll: true, focusVisible: false });
    this.#motion.play(this.tick, [{ scale: '0.2', rotate: '-40deg' }, { scale: '1', rotate: '0deg' }], { spring: 'bouncy' });
    [this.line, ...this.points.children].forEach((el, i) => this.#motion.play(el, LINE_COMES, { spring: 'snappy', delay: 60 + i * APART_MS, fill: 'backwards' }));
  }

  // How much of the time to read is over, 0 to 1, which fills the button that goes on.
  rests(part) { this.nextBtn.style.setProperty('--vt-part', part.toFixed(3)); }

  // Whether it is being shown how: no need to ask for that again.
  set shows(on) { this.el.toggleAttribute('data-shows', on); }

  // Somebody may not know how: the way out of that stands out.
  nudge(on) { this.showBtn.toggleAttribute('data-calls', on); }

  focus() { this.title.focus({ preventScroll: true }); }

  // One frame. target: the box it is about, or null. room: the window's size. area: the part of the
  // window it is in the middle of without a target, where that is not all of it. keep: the boxes it
  // keeps off.
  step(target, { room, area, keep, ms, glides }) {
    if (!this.#size.w) return;
    const { side, ...place } = placeBubble({ target, size: this.#size, room, area, keep, prefer: this.#side });
    const to = { ...place, ...this.#size };
    this.#side = side;
    const now = glides && !this.#isNew ? this.#follower.step(to, ms) : this.#follower.jump(to);
    this.#isNew = false;
    this.el.toggleAttribute('data-travels', Math.hypot(to.x - now.x, to.y - now.y) > TRAVELS);
    const at = `${['x', 'y', 'w', 'h', 'tail'].map(key => now[key].toFixed(1)).join(' ')} ${side}`;
    if (at === this.#at) return;
    this.#at = at;
    this.el.dataset.side = side ?? 'none';
    Object.assign(this.el.style, { left: `${now.x}px`, top: `${now.y}px`, width: `${now.w}px`, height: `${now.h}px` });
    this.el.style.setProperty('--vt-tail', `${now.tail}px`);
    for (const glass of [this.card, this.tail]) placeGlass(glass);
  }

  dispose() { this.#sized.disconnect(); }
}
