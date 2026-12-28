// A pixel pet as it is drawn: its pose, where it stands and which way it faces, and all that moves it.
// What it does and why is up to whoever has it, the notch (pet.mjs) or the settings (pet-tiles.mjs).
//
// Its poses are pictures side by side on one sheet, behind a window the size of one, so all it does is
// moved transforms. While nothing moves it, nothing runs.

import { h } from './dom.mjs';
import { PETS, FOODS } from './pet-sprites.mjs';
import { petImage, thingImage } from './pet-sheet.mjs';
import { PERFORMED, pose } from './pet-tricks.mjs';

const NEAR = 6;             // pixels: with less room than that, a trick stays on the spot
const HOP = [{ translate: '0 0', easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' }, { translate: '0 -9px', easing: 'cubic-bezier(0.6, 0, 0.8, 0.2)' }, { translate: '0 0' }];

// Poses in turns, for as long as it lasts.
export const frames = (...names) => [...names, names[0]].map((name, i) => ({ transform: pose(name), offset: i / names.length, easing: 'steps(1, end)' }));

// Where a trick that goes `far` takes a pet that is `at`, with that much room to either side of the
// middle: the way it faces, or else the other way.
export function landing({ at, left, reach, far = 0 }) {
  for (const way of left ? [-1, 1] : [1, -1]) {
    const to = Math.max(-reach, Math.min(reach, at + way * far));
    if (Math.abs(to - at) >= NEAR) return to;
  }
  return at;
}

export class PetBody {
  #motion;
  #kind = null;
  #running = new Set();     // the moves going on, its own and those of its food
  #props = new Set();       // what a trick needs, there for as long as that

  at = 0;                   // pixels from the middle of its place
  left = false;             // which way it faces

  constructor({ motion }) {
    this.#motion = motion;
    this.sheetEl = h('span', { class: 'vt-pet-sheet' });
    this.bodyEl = h('span', { class: 'vt-pet-body' }, this.sheetEl);
    this.el = h('span', { class: 'vt-pet-walker' }, this.bodyEl);
  }

  // Whether it moves at all: with less motion it only changes its pose.
  get moves() { return this.#motion.effective === 'full'; }

  become(kind) {
    this.#kind = kind;
    this.sheetEl.style.backgroundImage = petImage(PETS[kind]);
  }

  show(name) { this.sheetEl.style.transform = pose(name); }

  place(at) {
    this.at = at;
    this.el.style.transform = at ? `translateX(${at}px)` : '';
  }

  face(left) {
    if (left === this.left) return;
    this.left = left;
    this.bodyEl.classList.toggle('vt-left', left);
  }

  // A pixel at a time, as a pixel pet does.
  walk({ to, ms }) {
    if (!this.moves) return;
    const from = this.at, steps = Math.abs(to - from);
    this.face(to < from);
    this.place(to);
    this.play(this.el, [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: ms, easing: `steps(${steps}, end)` });
    this.play(this.sheetEl, frames('step', 'stand'), { duration: 260, iterations: Math.max(1, Math.round(ms / 260)) });
  }

  hop(times = 1) { return this.play(this.bodyEl, HOP, { duration: 380, iterations: times }); }

  // One of its tricks, with that much room to either side. Resolves when it is over or cut short.
  async perform(name, reach = 0) {
    if (!this.moves) return;
    this.stop();
    this.show('stand');
    const trick = PERFORMED[name], from = this.at, to = landing({ at: from, left: this.left, reach, far: trick.far });
    if (to !== from) this.face(to < from);
    this.place(to);
    const { ms, walker, body, sheet, things = [] } = trick({ way: this.left ? -1 : 1, from, to, food: FOODS[this.#kind] });
    const parts = [[this.el, walker], [this.bodyEl, body], [this.sheetEl, sheet]].filter(([, moves]) => moves);
    await Promise.all([
      ...parts.map(([el, moves]) => this.play(el, moves, { duration: ms })),
      ...things.map(thing => this.#throw(thing)),
    ]);
  }

  async #throw({ picture, frames: moves, ms, delay = 0 }) {
    const el = this.thing(picture, 'vt-pet-prop');
    this.#props.add(el);
    await this.play(el, moves, { duration: ms, delay, fill: 'both' });
    this.#props.delete(el);
    el.remove();
  }

  // Something small beside it, on what goes along with it.
  thing(picture, name, on = this.el) {
    const el = h('span', { class: `vt-pet-thing ${name}` });
    el.style.backgroundImage = thingImage(picture);
    on.append(el);
    return el;
  }

  // Resolves when it is over, or cut short, or at once with reduced motion.
  play(el, keyframes, options) {
    const speed = this.#motion.speed || 1;
    return this.keep(this.moves ? el.animate(keyframes, { ...options, duration: options.duration / speed, delay: (options.delay ?? 0) / speed }) : null);
  }

  // move: an Animation, or null for none. Resolves when it is over.
  async keep(move) {
    if (!move) return;
    this.#running.add(move);
    await move.finished.catch(() => {});
    this.#running.delete(move);
  }

  // What it is doing, not what is done for it: food on its way arrives.
  stop() {
    const own = [this.el, this.bodyEl, this.sheetEl, ...this.#props];
    for (const move of this.#running) if (own.includes(move.effect.target)) move.cancel();
  }
}
