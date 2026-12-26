// A picture that was taken of a page lifts off it, with the light of a camera, and flies into the
// notch, which takes it in (issue #303). The way down and the way across have springs of their own,
// so it flies in a curve. What takes it in gives a little.

import { h } from './dom.mjs';

const LIFT = 0.9;            // its size while it leaves the page
const TAKE_OFF_MS = 190;
const LAND_MS = 330;         // from there until the notch has it
const SMALLEST = 0.04;

export class ShotFlight {
  #root; #motion; #goal; #said; #el = null;

  // motion: Motion, or one behind a switch of its own. goal(): the element it flies into, or null.
  constructor({ root, motion, goal }) {
    this.#root = root;
    this.#motion = motion;
    this.#goal = goal;
    this.#said = h('div', { class: 'vt-visually-hidden', role: 'status' });
    root.append(this.#said);
  }

  // For a screen reader, as the notch only shows it.
  say(text) { this.#said.textContent = ''; this.#said.textContent = text; }

  // picture: an element of the picture. box: where it is in the window. Resolves when it is there.
  async fly({ picture, box }) {
    this.stop();
    const goal = this.#goal();
    if (this.#motion.effective !== 'full' || !goal || !box?.width || !box.height) return;
    const to = goal.getBoundingClientRect();
    const root = this.#root.getBoundingClientRect(), middle = b => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
    const from = middle(box), end = middle(to), size = Math.max(SMALLEST, Math.min(to.width / box.width, to.height / box.height) * 0.8);
    const flash = h('div', { class: 'vt-shot-flash' }), card = h('div', { class: 'vt-shot-card' }, picture, flash), fall = h('div', {}, card);
    const el = this.#el = h('div', { class: 'vt-shot', 'aria-hidden': 'true', style: {
      left: `${box.left - root.left}px`, top: `${box.top - root.top}px`, width: `${box.width}px`, height: `${box.height}px` } }, fall);
    this.#root.append(el);

    const play = (part, frames, spring, delay = 0) => this.#motion.animate(part, frames, { spring, delay, fill: 'both' });
    play(flash, [{ opacity: 0.9 }, { opacity: 0 }], 'snappy');
    play(card, [{ scale: '1', borderRadius: '0px' }, { scale: String(LIFT), borderRadius: '22px' }], 'snappy');
    play(el, [{ translate: '0px 0px' }, { translate: `${end.x - from.x}px 0px` }], 'glide', TAKE_OFF_MS);
    play(fall, [{ translate: '0px 0px', scale: '1' }, { translate: `0px ${end.y - from.y}px`, scale: String(size / LIFT) }], 'snappy', TAKE_OFF_MS);
    await play(el, [{ opacity: 1 }, { opacity: 0 }], 'snappy', TAKE_OFF_MS + LAND_MS / 2);
    if (this.#el !== el) return;
    this.stop();
    this.#motion.animate(goal, [{ scale: '1.16 0.95' }, { scale: '1' }], { spring: 'bouncy' });
  }

  stop() { this.#el?.remove(); this.#el = null; }
}
