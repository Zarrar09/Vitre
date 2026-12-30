// The first thing somebody new sees (issue #390): the logo, made by the window itself. It is dark, the
// notch lights up where it is, its light goes over the whole window, and in that light is the name.
// It waits there for a press, as that is also what allows it to sound.

import { h } from '../dom.mjs';
import { soundSwitch } from './tones.mjs';

const PILL_MS = 260, LIGHT_MS = 640, WORD_MS = 860, LETTER_MS = 75, REST_MS = 1500, NEXT_MS = 110;
const RISES = { stiffness: 120, damping: 18 };

export class TourStart {
  #motion; #rays;

  // rays: a TourRays, tones: a TourTones. onBegin(), onLeave(): which of the two was pressed.
  constructor({ motion, rays, tones, onBegin, onLeave }) {
    this.#motion = motion;
    this.#rays = rays;
    this.night = h('div', { class: 'vt-tour-night', 'aria-hidden': 'true' });
    this.pill = h('span', { class: 'vt-tour-pill', 'aria-hidden': 'true' });
    this.word = h('h1', { class: 'vt-tour-word', 'aria-label': 'Vitre' }, ...[...'Vitre'].map(letter => h('span', { 'aria-hidden': 'true', text: letter })));
    this.beginBtn = h('button', { class: 'vt-tool-btn vt-tool-primary vt-tour-begin', type: 'button', onclick: onBegin }, 'Begin', h('kbd', { 'aria-hidden': 'true', text: 'Enter \u21b5' }));
    this.leaveBtn = h('button', { class: 'vt-tool-btn', type: 'button', text: 'Not now', onclick: onLeave });
    this.line = h('p', { class: 'vt-tour-says', text: 'This browser likes to disappear.' });
    this.foot = h('div', { class: 'vt-tour-starts' }, this.beginBtn, this.leaveBtn, soundSwitch(tones, { cls: 'vt-tool-btn vt-tour-sound', words: true }));
    this.el = h('div', { class: 'vt-tour-start', role: 'dialog', 'data-beside-page': '', 'aria-label': 'Welcome to Vitre' }, this.pill, h('div', { class: 'vt-tour-name' }, this.word, this.line, this.foot));
  }

  // The notch is this box, at the right edge or not.
  place(box, isRight) {
    Object.assign(this.pill.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`, borderRadius: `${box.r}px` });
    this.#rays.from(box, isRight);
  }

  // Its order is that of the logo: the notch, the light, the name.
  show() {
    const play = (el, frames, delay, spring = RISES) => this.#motion.play(el, frames, { spring, delay, fill: 'backwards' });
    play(this.pill, [{ opacity: 0, scale: '0.4 0.1' }, { opacity: 1, scale: '1 1' }], PILL_MS, 'bouncy');
    [...this.word.children].forEach((letter, i) => play(letter, [{ opacity: 0, translate: '-14px 0' }, { opacity: 1, translate: '0 0' }], WORD_MS + i * LETTER_MS));
    [this.line, ...this.foot.children].forEach((el, i) => play(el, [{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], REST_MS + i * NEXT_MS));
    this.el.ownerDocument.defaultView.setTimeout(() => { if (this.el.isConnected) this.#rays.open(); }, this.#motion.effective === 'full' ? LIGHT_MS / this.#motion.speed : 0);
    this.beginBtn.focus({ preventScroll: true, focusVisible: false });
  }

  // The light goes on over the window, and the night with it.
  async leave() {
    this.el.setAttribute('inert', '');
    this.#rays.shut();
    const away = (el, frames, spring) => this.#motion.animate(el, frames, { spring, fill: 'forwards' });
    await Promise.all([away(this.el, [{ opacity: 1 }, { opacity: 0 }], 'snappy'), away(this.word, [{ scale: '1' }, { scale: '1.06' }], 'gentle'), away(this.night, [{ opacity: 1 }, { opacity: 0 }], 'gentle')]);
    this.el.remove();
    this.night.remove();
  }
}
