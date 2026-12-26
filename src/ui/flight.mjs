// What a person takes from a page flies into the notch, which takes it in: a picture of the page
// lifts off it with the light of a camera (issue #303), and a file comes out of where the link was
// pressed (issue #307). The way down and the way across have springs of their own, so it flies in a
// curve. What takes it in gives a little.

import { h } from './dom.mjs';

const TAKE_OFF_MS = 190;
const LAND_MS = 330;         // from there until the notch has it
const SMALLEST = 0.04;

// How each kind looks and leaves the page. lift: its size once it is off it.
export const LOOKS = {
  picture: { lift: 0.9, flash: true, off: [{ scale: '1', borderRadius: '0px' }, { scale: '0.9', borderRadius: '22px' }], spring: 'snappy' },
  file: { lift: 1, flash: false, off: [{ scale: '0.2', opacity: 0 }, { scale: '1', opacity: 1 }], spring: 'pop' },
};

export class Flight {
  #root; #goal; #said; #el = null;

  // goal(): the element things fly into, or null while there is none to see.
  constructor({ root, goal }) {
    this.#root = root;
    this.#goal = goal;
    this.#said = h('div', { class: 'vt-visually-hidden', role: 'status' });
    root.append(this.#said);
  }

  get isUp() { return !!this.#el; }

  // For a screen reader, as the notch only shows it.
  say(text) { this.#said.textContent = ''; this.#said.textContent = text; }

  // what: an element of it. look: a name of LOOKS. box: where it is in the window. motion: Motion, or
  // one behind a switch of its own. Resolves when it is there, or at once when it does not fly.
  async fly({ what, look, box, motion }) {
    this.stop();
    const goal = this.#goal(), { lift, flash, off, spring } = LOOKS[look];
    if (motion.effective !== 'full' || !goal || !box?.width || !box.height) return;
    const to = goal.getBoundingClientRect(), root = this.#root.getBoundingClientRect();
    const middle = b => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
    const from = middle(box), end = middle(to), size = Math.max(SMALLEST, Math.min(to.width / box.width, to.height / box.height) * 0.8);
    const light = flash ? h('div', { class: 'vt-flight-flash' }) : null, card = h('div', { class: 'vt-flight-card' }, what, light), fall = h('div', {}, card);
    const el = this.#el = h('div', { class: 'vt-flight', 'data-look': look, 'aria-hidden': 'true', style: {
      left: `${box.left - root.left}px`, top: `${box.top - root.top}px`, width: `${box.width}px`, height: `${box.height}px` } }, fall);
    this.#root.append(el);

    const play = (part, frames, spring, delay = 0) => motion.animate(part, frames, { spring, delay, fill: 'both' });
    if (light) play(light, [{ opacity: 0.9 }, { opacity: 0 }], 'snappy');
    play(card, off, spring);
    play(el, [{ translate: '0px 0px' }, { translate: `${end.x - from.x}px 0px` }], 'glide', TAKE_OFF_MS);
    play(fall, [{ translate: '0px 0px', scale: '1' }, { translate: `0px ${end.y - from.y}px`, scale: String(size / lift) }], 'snappy', TAKE_OFF_MS);
    await play(el, [{ opacity: 1 }, { opacity: 0 }], 'snappy', TAKE_OFF_MS + LAND_MS / 2);
    if (this.#el !== el) return;
    this.stop();
    motion.animate(goal, [{ scale: '1.16 0.95' }, { scale: '1' }], { spring: 'bouncy' });
  }

  stop() { this.#el?.remove(); this.#el = null; }
}
