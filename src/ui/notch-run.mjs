// The strip the pet runs on (issue #333), by the rules of src/core/notch-run.mjs: a black notch is
// jumped, food is caught. It waits for the first press, and costs nothing until then.

import { h } from './dom.mjs';
import { confetti } from './confetti.mjs';
import { FOODS, PETS } from './pet-sprites.mjs';
import { petImage, POSES, thingImage } from './pet-sheet.mjs';
import { FOOD, NotchRun, PET } from '../core/notch-run.mjs';

const STRIDE = 26;                   // pixels between two steps
const FAR = { every: 592, share: 0.06 };   // the sky goes by slower, and repeats
const LEAP = [{ transform: 'scale(0.86, 1.16)' }, { transform: 'none' }], LAND = [{ transform: 'scale(1.16, 0.82)' }, { transform: 'none' }];
const POP = [{ transform: 'scale(1.35)' }, { transform: 'none' }];
const SHAKE = [0, -7, 6, -4, 2, 0].map(x => ({ transform: `translateX(${x}px)` }));
const at = (x, y) => `translate(${x}px, ${-y}px)`;

export class NotchRunStrip {
  #run; #motion; #best; #kind; #root; #win;
  #things = new Map();                // id of a thing -> its element
  #frame = 0; #last = 0; #gone = 0; #wasUp = false;

  // kind: of the pet. best: { get(), set(score) }. root: Vitre's layer, for what flies out.
  constructor({ kind, best, motion, root }) {
    this.#motion = motion;
    this.#best = best;
    this.#kind = kind;
    this.#root = root;
    this.#win = root.ownerDocument.defaultView;
    this.#run = new NotchRun({ width: FAR.every });
    this.skyEl = h('span', { class: 'vt-run-sky' });
    this.petEl = h('span', { class: 'vt-run-pet' }, this.bodyEl = h('span', { style: { backgroundImage: petImage(PETS[kind]) } }));
    this.scoreEl = h('b');
    this.bestEl = h('span');
    this.hintEl = h('span', { class: 'vt-run-hint' });
    this.shelfEl = h('span', { class: 'vt-run-shelf' });
    this.el = h('button', { class: 'vt-run', type: 'button', 'aria-label': 'Jump over the notches, with Space or a click', onpointerdown: e => { if (!e.button) this.press(); }, onpointerup: () => this.release() },
      this.skyEl, h('span', { class: 'vt-run-score' }, this.scoreEl, this.bestEl), this.hintEl, this.shelfEl, this.petEl);
    this.#run.on('jump', () => this.#motion.animate(this.bodyEl, LEAP, { spring: 'pop' }));
    this.#run.on('caught', ({ id }) => this.#catch(id));
    this.#run.on('passed', () => this.#tell());
    this.#run.on('over', () => this.#over());
    this.#tell();
    this.#pose('stand');
  }

  press() {
    if (this.#run.state !== 'running') this.#run.width = this.el.clientWidth || FAR.every;
    this.#run.press();
    this.#tell();
    if (!this.#frame) { this.#last = this.#win.performance.now(); this.#frame = this.#win.requestAnimationFrame(this.#next); }
  }
  release() { this.#run.release(); }

  #next = now => {
    const run = this.#run, seconds = (now - this.#last) / 1000;
    this.#last = now;
    run.step(seconds);
    this.#gone += run.speed * Math.min(seconds, 0.05);
    this.#draw();
    this.#frame = run.state === 'running' ? this.#win.requestAnimationFrame(this.#next) : 0;
  };

  #draw() {
    const { things, y, isUp, state } = this.#run;
    this.petEl.style.transform = at(PET.x, y);
    this.skyEl.style.transform = at(-((this.#gone * FAR.share) % FAR.every), 0);
    if (this.#wasUp && !isUp) this.#motion.animate(this.bodyEl, LAND, { spring: 'pop' });
    this.#wasUp = isUp;
    this.#pose(state === 'over' ? 'blink' : isUp || Math.floor(this.#gone / STRIDE) % 2 ? 'step' : 'stand');
    const there = new Set();
    for (const thing of things) {
      there.add(thing.id);
      if (!this.#things.has(thing.id)) this.#add(thing);
      this.#things.get(thing.id).style.transform = at(thing.x, thing.y);
    }
    for (const [id, el] of this.#things) if (!there.has(id)) { el.remove(); this.#things.delete(id); }
  }

  #pose(name) { this.bodyEl.style.backgroundPositionX = `${-POSES.indexOf(name) * PET.size}px`; }

  #add({ id, kind, width, height }) {
    const el = kind === 'food' ? h('span', { class: 'vt-run-food', style: { width: `${FOOD}px`, height: `${FOOD}px`, backgroundImage: thingImage(FOODS[this.#kind]) } })
      : h('span', { class: 'vt-run-notch', style: { width: `${width}px`, height: `${height}px` } });
    this.#things.set(id, el);
    this.shelfEl.before(el);
  }

  #catch() {
    this.#tell();
    this.#motion.animate(this.scoreEl, POP, { spring: 'pop' });
  }

  #over() {
    const { score } = this.#run, before = this.#best.get();
    if (score > before) this.#best.set(score);
    this.#tell();
    this.#motion.animate(this.shelfEl.parentElement, SHAKE, { spring: 'snappy' });
    if (before && score > before) confetti(this.scoreEl, { root: this.#root, motion: this.#motion });
  }

  #tell() {
    const { state, score } = this.#run, best = this.#best.get();
    this.scoreEl.textContent = state === 'waiting' ? '' : String(score);
    this.bestEl.textContent = best ? `${state === 'waiting' ? 'Best' : ' \u00b7 best'} ${best}` : '';
    this.hintEl.textContent = { waiting: 'Space or a click to jump', running: '', over: 'Once more?' }[state];
  }

  dispose() { this.#win.cancelAnimationFrame(this.#frame); }
}
