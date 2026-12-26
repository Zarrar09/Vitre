// A small pixel pet that lives on top of the notch (issue #120). It walks up and down there, sits,
// bobs to music, hops when a download or a timer is done, and falls asleep when nothing goes on.
// A click gives it something to eat, a right click another pet, and it likes to be petted: a pointer
// on it has it close its eyes, and one that goes back and forth gets hearts (issue #302).
//
// It stands on whatever the notch is at the time, the pill, its column or a card: the stylesheet
// (pet.css) anchors it there. Its poses are pictures side by side on one sheet, behind a window
// the size of one, so all it does is moved transforms. While it sleeps nothing runs at all.

import { h } from './dom.mjs';
import { Menu } from './menu.mjs';
import { Emitter } from '../core/emitter.mjs';
import { PET_NAMES, Strokes, isHungry, nextMove } from '../core/pet.mjs';
import { PETS, FOODS, HEART } from './pet-sprites.mjs';
import { POSES, petImage, thingImage } from './pet-sheet.mjs';

export const FED_KEY = 'state.petFed';

const SIZE = 32;            // of a pose, in pixels: --vt-pet in pet.css
const FEET = 11;            // from its middle to its feet, which stay on the notch
const ASKS_MS = 2600;       // how long it shows what it would like
const HEART_MS = 1300;
const HEART_EVERY_MS = 1000;   // one at a time, however fast the hand
const HOP_AFTER = 7;        // strokes, and it hops for joy, once
const CARESS_MS = 420;      // between strokes nobody makes
const LEAN_MS = 260;        // it leans into a stroke for this long
const LET_GO_MS = 450;      // a stroke may go past its sides for this long
const pose = name => `translateX(${-POSES.indexOf(name) * SIZE}px)`;
const frames = (...names) => [...names, names[0]].map((name, i) => ({ transform: pose(name), offset: i / names.length, easing: 'steps(1, end)' }));
const HOP = [{ translate: '0 0', easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' }, { translate: '0 -9px', easing: 'cubic-bezier(0.6, 0, 0.8, 0.2)' }, { translate: '0 0' }];

export class NotchPet {
  #settings; #prefs; #motion; #now; #island; #model; #root;
  #unsubs = [];
  #menu = null;
  #kind = 'none';
  #at = 0;                  // pixels from the middle of the notch
  #left = false;            // which way it faces
  #wokeAt = 0;              // 0 while it sleeps
  #next = 0;                // the timer to its next move
  #asking = 0;
  #ride = null;
  #eating = false;
  #petted = false;          // the pointer is on it, or was a moment ago
  #letGo = 0;
  #strokes = new Strokes();
  #stroked = 0;             // how often, since the pointer came
  #upright = 0;             // the timer to when it leans no more
  #lovedAt = 0;
  #running = new Set();     // the moves going on, its own and those of its food
  #events = new Emitter('stroke', 'feed');

  // downloads, tools: what it is glad about, optional. island: the notch it lives on.
  constructor({ root, settings, prefs, motion, model, island, downloads = null, tools = null, now = Date.now }) {
    this.#root = root;
    this.#settings = settings;
    this.#prefs = prefs;
    this.#motion = motion;
    this.#model = model;
    this.#island = island;
    this.#now = now;
    this.sheetEl = h('span', { class: 'vt-pet-sheet' });
    this.bodyEl = h('span', { class: 'vt-pet-body' }, this.sheetEl);
    this.wishEl = h('span', { class: 'vt-pet-wish', hidden: true }, h('span', { class: 'vt-pet-thing' }));
    this.walkerEl = h('span', { class: 'vt-pet-walker' }, this.wishEl, this.bodyEl);
    this.el = h('button', { class: 'vt-pet', type: 'button', tabindex: '-1', hidden: true }, this.walkerEl);
    island.cardEl.after(this.el);
    island.carry((from, to, spring) => this.#carry(from, to, spring));

    this.el.addEventListener('click', () => this.feed());
    this.el.addEventListener('contextmenu', e => this.#openMenu(e));
    // The column stays open for a pointer that goes up to the pet.
    this.el.addEventListener('pointerenter', () => { island.hold(true); this.wake(); this.#ask(); this.#comfort(); });
    this.el.addEventListener('pointerleave', () => { island.hold(false); this.#letGo = setTimeout(() => this.#release(), LET_GO_MS); });
    this.el.addEventListener('pointermove', e => { const way = this.#strokes.at(e.clientX, this.#now()); if (way) this.#stroke(way); });
    island.notch.addEventListener('pointerenter', () => { this.wake(); this.#ask(); });
    this.#unsubs.push(settings.on('notch.pet', () => this.#become(settings.get('notch.pet'))));
    if (downloads) this.#unsubs.push(downloads.on('change', d => { if (d.done) this.cheer(); }));
    if (tools) this.#unsubs.push(tools.on(() => { if (tools.activity()?.kind === 'alarm') this.cheer(); }));
    this.#become(settings.get('notch.pet'));
  }

  // Somebody petted it, or gave it something.
  on(name, fn) { return this.#events.on(name, fn); }

  get awake() { return this.#wokeAt > 0; }
  get hungry() { return isHungry(this.#prefs.get(FED_KEY, 0), this.#now()); }
  get #moves() { return this.#motion.effective === 'full'; }

  #become(kind) {
    this.#kind = kind;
    this.#rest();
    this.el.hidden = !PETS[kind];
    if (this.el.hidden) return;
    this.sheetEl.style.backgroundImage = petImage(PETS[kind]);
    this.wishEl.firstElementChild.style.backgroundImage = thingImage(FOODS[kind]);
    this.el.title = `Move back and forth to pet the ${PET_NAMES[kind].toLowerCase()}, click to feed it, right click for another pet`;
    this.el.setAttribute('aria-label', `Feed the ${PET_NAMES[kind].toLowerCase()}`);
    this.wake();
  }

  // ---- What it does

  wake() {
    if (this.el.hidden) return;
    const slept = !this.awake;
    this.#wokeAt = this.#now();
    if (!slept) return;
    this.#show('stand');
    this.#soon(1200);
  }

  #sleep() {
    this.#rest();
    this.#show('sleep');
  }

  #rest() {
    clearTimeout(this.#next);
    this.#wokeAt = 0;
    this.#stop();
  }

  #soon(ms) {
    clearTimeout(this.#next);
    this.#next = setTimeout(() => this.#move(), ms);
  }

  #move() {
    if (this.#petted) { this.#wokeAt = this.#now(); this.#soon(ASKS_MS); return; }
    // Out of sight, as while the sidebar is open, it may as well sleep.
    if (!this.el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) { this.#sleep(); return; }
    const move = nextMove({ at: this.#at, reach: this.#reach, awake: this.#now() - this.#wokeAt, music: this.#model.list().some(t => t.audible && !t.muted) });
    if (move.kind === 'sleep') { this.#sleep(); return; }
    if (move.kind === 'walk') this.#walk(move);
    else if (move.kind === 'turn') this.#face(!this.#left);
    else if (move.kind === 'bob') this.#play(this.bodyEl, [{ translate: '0 0', easing: 'steps(1, end)' }, { translate: '0 -2px', offset: 0.5, easing: 'steps(1, end)' }, { translate: '0 0' }], { duration: 520, iterations: Math.round(move.ms / 520) });
    else this.#play(this.sheetEl, frames('blink', 'stand'), { duration: 260, delay: move.ms / 2 });
    this.#soon(move.ms + 600);
  }

  // By the width its place ends up at, which is in its style, also while it still springs there.
  get #reach() { return Math.max(0, Math.floor(parseFloat(this.#island.perch.style.width) / 2 - FEET) || 0); }

  // A pixel at a time, as a pixel pet does.
  #walk({ to, ms }) {
    if (!this.#moves) return;
    const from = this.#at, steps = Math.abs(to - from);
    this.#face(to < from);
    this.#place(to);
    this.#play(this.walkerEl, [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: ms, easing: `steps(${steps}, end)` });
    this.#play(this.sheetEl, frames('step', 'stand'), { duration: 260, iterations: Math.max(1, Math.round(ms / 260)) });
  }

  #place(at) {
    this.#at = at;
    this.walkerEl.style.transform = at ? `translateX(${at}px)` : '';
  }

  #face(left) {
    if (left === this.#left) return;
    this.#left = left;
    this.sheetEl.parentElement.classList.toggle('vt-left', left);
  }

  #show(name) { this.sheetEl.style.transform = pose(name); }

  // It hops, for something that is done.
  cheer() {
    if (this.el.hidden) return;
    this.#wokeAt = this.#now();
    this.#show('stand');
    this.#stop();
    this.#play(this.bodyEl, HOP, { duration: 380, iterations: 3 });
    this.#soon(2000);
  }

  // Shows what it would like, if it is hungry.
  #ask() {
    if (this.el.hidden || !this.hungry || !this.wishEl.hidden) return;
    this.wishEl.hidden = false;
    this.#motion.animate(this.wishEl, [{ opacity: 0, scale: '0.4' }, { opacity: 1, scale: '1' }], { spring: 'pop' });
    this.#asking = setTimeout(() => { this.wishEl.hidden = true; }, ASKS_MS);
  }

  // ---- Being petted

  // It stands still for the pointer and closes its eyes.
  #comfort() {
    clearTimeout(this.#letGo);
    if (this.#petted || this.#eating) return;
    this.#petted = true;
    this.#stroked = 0;
    this.#stop();
    this.#show('blink');
  }

  #release() {
    if (!this.#petted) return;
    this.#petted = false;
    this.#lean(0);
    this.#island.still(false);
    if (this.#eating) return;
    this.#show('stand');
    this.#soon(700);
  }

  // It leans into the hand. The notch stays as it is meanwhile, or it would take the pet away from
  // under it (issue #352).
  #stroke(way) {
    if (!this.#petted || this.#eating) return;
    this.#stroked++;
    this.#wokeAt = this.#now();
    this.#island.still(true);
    this.wishEl.hidden = true;
    this.#lean(way);
    if (this.#stroked === HOP_AFTER) this.#play(this.bodyEl, HOP, { duration: 380 });
    this.#love();
    this.#events.emit('stroke');
  }

  // -1 or 1 to a side, 0 for upright. A transition (pet.css) takes it there from wherever it is, so
  // quick strokes rock it and never have it jump.
  #lean(way) {
    clearTimeout(this.#upright);
    if (way) this.bodyEl.dataset.lean = way; else delete this.bodyEl.dataset.lean;
    if (way) this.#upright = setTimeout(() => this.#lean(0), LEAN_MS);
  }

  // Petted by nobody's pointer, for the welcome to show how.
  async caress() {
    if (this.el.hidden) return;
    this.wake();
    this.#comfort();
    for (const way of [1, -1, 1]) {
      this.#stroke(way);
      await new Promise(done => setTimeout(done, CARESS_MS));
    }
    this.#release();
  }

  // A heart goes up from it, once in a while.
  async #love() {
    if (this.#now() - this.#lovedAt < HEART_EVERY_MS) return;
    this.#lovedAt = this.#now();
    const heart = this.#thing(HEART, 'vt-pet-heart', this.walkerEl);
    await this.#play(heart, [{ transform: 'translateY(8px) scale(0.5)', opacity: 0 }, { transform: 'translateY(2px) scale(1)', opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.65 }, { transform: 'translateY(-14px) scale(1)', opacity: 0 }], { duration: HEART_MS, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' });
    if (!this.#moves) await new Promise(done => setTimeout(done, HEART_MS));
    heart.remove();
  }

  // ---- Food

  async feed() {
    if (this.el.hidden || this.#eating) return;
    this.#eating = true;
    this.#events.emit('feed');
    this.#prefs.set(FED_KEY, this.#now());
    clearTimeout(this.#asking);
    clearTimeout(this.#next);
    this.wishEl.hidden = true;
    this.#wokeAt = this.#now();
    this.#stop();
    this.#show('stand');
    const food = this.#thing(FOODS[this.#kind], 'vt-pet-food');
    await this.#play(food, [{ transform: 'translateY(-26px)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' });
    // Bite by bite.
    this.#play(this.sheetEl, frames('blink', 'stand'), { duration: 240, iterations: 4 });
    await this.#play(food, [{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: 960, easing: 'steps(4, end)' });
    food.remove();
    this.#lovedAt = 0;
    await this.#love();
    this.#eating = false;
    if (this.awake) this.#soon(800);
  }

  #thing(picture, name, on = this.bodyEl) {
    const el = h('span', { class: `vt-pet-thing ${name}` });
    el.style.backgroundImage = thingImage(picture);
    on.append(el);
    return el;
  }

  // Resolves when it is over, or cut short, or at once with reduced motion.
  #play(el, keyframes, options) {
    const speed = this.#motion.speed || 1;
    return this.#keep(this.#moves ? el.animate(keyframes, { ...options, duration: options.duration / speed }) : null);
  }

  // move: an Animation, or null for none. Resolves when it is over.
  async #keep(move) {
    if (!move) return;
    this.#running.add(move);
    await move.finished.catch(() => {});
    this.#running.delete(move);
  }

  // What it is doing, not what is done for it: food on its way arrives.
  #stop() {
    const own = [this.walkerEl, this.bodyEl, this.sheetEl];
    for (const move of this.#running) if (own.includes(move.effect.target)) move.cancel();
  }

  // The notch's box takes another shape. What stands on it goes up or down with it, and in from
  // its edge.
  #carry(from, to, spring) {
    const reach = this.#reach, at = this.#at;
    if (Math.abs(at) > reach) {
      this.#stop();
      this.#place(Math.sign(at) * reach);
      this.#keep(this.#motion.play(this.walkerEl, [{ transform: `translateX(${at}px)` }, { transform: `translateX(${this.#at}px)` }], { spring }));
    }
    this.#ride?.cancel();
    this.el.style.translate = to ? `0 ${to}px` : '';
    this.#ride = from === to ? null : this.#motion.play(this.el, [{ translate: `0 ${from}px` }, { translate: `0 ${to}px` }], { spring });
  }

  #openMenu(e) {
    e.preventDefault();
    e.stopPropagation();
    const pick = kind => this.#settings.set('notch.pet', kind);
    (this.#menu ??= new Menu(this.#root)).open([
      ...Object.entries(PET_NAMES).map(([kind, name]) => ({ label: name, disabled: kind === this.#kind, run: () => pick(kind) })),
      'separator',
      { label: 'No pet', run: () => pick('none') },
    ], e.clientX, e.clientY, { label: 'Choose a pet' });
  }

  dispose() {
    clearTimeout(this.#asking);
    clearTimeout(this.#letGo);
    clearTimeout(this.#upright);
    this.#rest();
    this.#island.carry(null);
    for (const off of this.#unsubs) off();
    this.#menu?.dispose();
    this.el.remove();
  }
}
