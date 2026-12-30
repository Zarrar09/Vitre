// A small pixel pet that lives on top of the notch (issue #120). It walks up and down there, sits,
// bobs to music, hops when a download or a timer is done, and falls asleep when nothing goes on.
// A click gives it something to eat, a right click another pet, and it likes to be petted: a pointer
// on it has it close its eyes, and one that goes back and forth gets hearts (issue #302). With time it
// learns tricks (issue #382), which it does now and then, and for whoever strokes it for long.
//
// It stands on whatever the notch is at the time, the pill, its column or a card: the stylesheet
// (pet.css) anchors it there. How it is drawn and moves is in pet-body.mjs. While it sleeps nothing
// runs at all.

import { h } from './dom.mjs';
import { Menu } from './menu.mjs';
import { Emitter } from '../core/emitter.mjs';
import { PET_NAMES, Strokes, isHungry, nextMove } from '../core/pet.mjs';
import { TRICKS } from '../core/pet-growth.mjs';
import { PETS, FOODS, HEART } from './pet-sprites.mjs';
import { thingImage } from './pet-sheet.mjs';
import { PetBody, frames } from './pet-body.mjs';

export const FED_KEY = 'state.petFed';

const FEET = 11;            // from its middle to its feet, which stay on the notch
const ASKS_MS = 2600;       // how long it shows what it would like
const HEART_MS = 1300;
const HEART_EVERY_MS = 1000;   // one at a time, however fast the hand
const HOP_AFTER = 7;        // strokes, and it hops for joy, once, or does a trick
const STAYS = ['spin', 'catch', 'flip', 'sparkle', 'shake'];     // those on the spot: under a hand
const SAYS_MS = 4200;       // how long it says what it has learned
const SHOWS_AFTER = 1600;   // ms after it came or was cared for
const CARESS_MS = 420;      // between strokes nobody makes
const LEAN_MS = 260;        // it leans into a stroke for this long
const LET_GO_MS = 450;      // a stroke may go past its sides for this long
const oneOf = list => list[Math.floor(Math.random() * list.length)];

export class NotchPet {
  #settings; #prefs; #motion; #now; #island; #model; #root; #growth;
  #body;
  #unsubs = [];
  #menu = null;
  #kind = 'none';
  #wokeAt = 0;              // 0 while it sleeps
  #next = 0;                // the timer to its next move
  #showing = 0;             // and to showing what it has learned
  #performs = false;
  #said = 0;                // the timer that ends what it says
  #asking = 0;
  #ride = null;
  #eating = false;
  #petted = false;          // the pointer is on it, or was a moment ago
  #letGo = 0;
  #strokes = new Strokes();
  #stroked = 0;             // how often, since the pointer came
  #upright = 0;             // the timer to when it leans no more
  #lovedAt = 0;
  #events = new Emitter('stroke', 'feed');

  // downloads, tools: what it is glad about, optional. island: the notch it lives on. growth: what it
  // has learned (PetGrowth).
  constructor({ root, settings, prefs, motion, model, island, growth, downloads = null, tools = null, now = Date.now }) {
    this.#root = root;
    this.#settings = settings;
    this.#prefs = prefs;
    this.#motion = motion;
    this.#model = model;
    this.#island = island;
    this.#growth = growth;
    this.#now = now;
    this.#body = new PetBody({ motion });
    this.wishEl = h('span', { class: 'vt-pet-wish', hidden: true }, h('span', { class: 'vt-pet-thing' }));
    this.#body.el.prepend(this.wishEl);
    this.sayEl = h('span', { class: 'vt-pet-says', role: 'status' });
    this.el = h('button', { class: 'vt-pet', type: 'button', tabindex: '-1', hidden: true }, this.#body.el, this.sayEl);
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
  // The tricks it knows.
  get tricks() { return this.#growth.known(this.#kind); }

  #become(kind) {
    this.#kind = kind;
    this.#rest();
    this.el.hidden = !PETS[kind];
    if (this.el.hidden) return;
    this.#body.become(kind);
    this.wishEl.firstElementChild.style.backgroundImage = thingImage(FOODS[kind]);
    this.el.title = `Move back and forth to pet the ${PET_NAMES[kind].toLowerCase()}, click to feed it, right click for another pet`;
    this.el.setAttribute('aria-label', `Feed the ${PET_NAMES[kind].toLowerCase()}`);
    this.wake();
    this.#lives();
  }

  // ---- What it does

  wake() {
    if (this.el.hidden) return;
    const slept = !this.awake;
    this.#wokeAt = this.#now();
    if (!slept) return;
    this.#body.show('stand');
    this.#soon(1200);
  }

  #sleep() {
    this.#rest();
    this.#body.show('sleep');
  }

  #rest() {
    clearTimeout(this.#next);
    this.#wokeAt = 0;
    this.#body.stop();
  }

  #soon(ms) {
    clearTimeout(this.#next);
    this.#next = setTimeout(() => this.#move(), ms);
  }

  #move() {
    if (this.#performs) return;       // it goes on when that is over
    if (this.#petted) { this.#wokeAt = this.#now(); this.#soon(ASKS_MS); return; }
    // Out of sight, as while the sidebar is open, it may as well sleep.
    if (!this.#seen) { this.#sleep(); return; }
    this.#lives();                    // a new day may have begun
    const move = nextMove({ at: this.#body.at, reach: this.#reach, awake: this.#now() - this.#wokeAt, tricks: this.#body.moves && this.tricks.length > 0, music: this.#model.list().some(t => t.audible && !t.muted) });
    if (move.kind === 'sleep') { this.#sleep(); return; }
    if (move.kind === 'trick') { this.perform(oneOf(this.tricks)); return; }
    if (move.kind === 'walk') this.#body.walk(move);
    else if (move.kind === 'turn') this.#body.face(!this.#body.left);
    else if (move.kind === 'bob') this.#body.play(this.#body.bodyEl, [{ translate: '0 0', easing: 'steps(1, end)' }, { translate: '0 -2px', offset: 0.5, easing: 'steps(1, end)' }, { translate: '0 0' }], { duration: 520, iterations: Math.round(move.ms / 520) });
    else this.#body.play(this.#body.sheetEl, frames('blink', 'stand'), { duration: 260, delay: move.ms / 2 });
    this.#soon(move.ms + 600);
  }

  get #seen() { return this.el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); }

  // By the width its place ends up at, which is in its style, also while it still springs there.
  get #reach() { return Math.max(0, Math.floor(parseFloat(this.#island.perch.style.width) / 2 - FEET) || 0); }

  // ---- What it has learned

  // One of its tricks. Whatever it did before is over then, and it goes on a moment later.
  async perform(name) {
    if (this.el.hidden || this.#eating || this.#performs || !this.#body.moves) return;
    clearTimeout(this.#next);
    this.#performs = true;
    this.#wokeAt = this.#now();
    this.wishEl.hidden = true;
    await this.#body.perform(name, this.#reach);
    this.#performs = false;
    if (!this.awake) return;
    this.#body.show(this.#petted ? 'blink' : 'stand');
    this.#soon(1400);
  }

  // For who strokes it for long.
  #enjoy() {
    const known = this.tricks.filter(name => STAYS.includes(name));
    if (known.length && this.#body.moves) this.perform(oneOf(known)); else this.#body.hop();
  }

  // It is there today, and somebody may care for it. What it learns by that it shows by itself, once.
  #lives(how) {
    this.#growth.lives(this.#kind, how);
    if (!this.#showing && this.#growth.fresh(this.#kind)) this.#showing = setTimeout(() => this.#present(), SHOWS_AFTER);
  }

  async #present() {
    this.#showing = 0;
    const kind = this.#kind, name = this.#growth.fresh(kind);
    if (!name || !this.awake) return;
    // Another time: out of sight, while it is busy, or while someone new is shown around.
    if (this.#eating || this.#petted || this.#performs || !this.#seen || this.#root.hasAttribute('data-vt-welcome')) { this.#showing = setTimeout(() => this.#present(), SHOWS_AFTER); return; }
    this.#growth.showed(kind);
    this.#say(`New trick: ${TRICKS[name]}`);
    await this.perform(name);
  }

  #say(text) {
    clearTimeout(this.#said);
    this.sayEl.textContent = text;
    this.sayEl.dataset.on = '';
    this.#said = setTimeout(() => { delete this.sayEl.dataset.on; this.#said = setTimeout(() => { this.sayEl.textContent = ''; }, 400); }, SAYS_MS);
  }

  // ----

  // It hops, for something that is done.
  cheer() {
    if (this.el.hidden) return;
    this.#wokeAt = this.#now();
    this.#body.show('stand');
    this.#body.stop();
    this.#body.hop(3);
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
    this.#body.stop();
    this.#body.show('blink');
  }

  #release() {
    if (!this.#petted) return;
    this.#petted = false;
    this.#lean(0);
    this.#island.still(false);
    if (this.#eating || this.#performs) return;
    this.#body.show('stand');
    this.#soon(700);
  }

  // It leans into the hand. The notch stays as it is meanwhile, or it would take the pet away from
  // under it (issue #352).
  #stroke(way) {
    if (!this.#petted || this.#eating || this.#performs) return;
    this.#stroked++;
    this.#wokeAt = this.#now();
    this.#island.still(true);
    this.wishEl.hidden = true;
    this.#lean(way);
    if (this.#stroked === HOP_AFTER) this.#enjoy();
    this.#love();
    this.#lives({ cared: true });
    this.#events.emit('stroke');
  }

  // -1 or 1 to a side, 0 for upright. A transition (pet.css) takes it there from wherever it is, so
  // quick strokes rock it and never have it jump.
  #lean(way) {
    clearTimeout(this.#upright);
    const { dataset } = this.#body.bodyEl;
    if (way) dataset.lean = way; else delete dataset.lean;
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
    const heart = this.#body.thing(HEART, 'vt-pet-heart');
    await this.#body.play(heart, [{ transform: 'translateY(8px) scale(0.5)', opacity: 0 }, { transform: 'translateY(2px) scale(1)', opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.65 }, { transform: 'translateY(-14px) scale(1)', opacity: 0 }], { duration: HEART_MS, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' });
    if (!this.#body.moves) await new Promise(done => setTimeout(done, HEART_MS));
    heart.remove();
  }

  // ---- Food

  async feed() {
    if (this.el.hidden || this.#eating) return;
    this.#eating = true;
    this.#events.emit('feed');
    this.#lives({ cared: true });
    this.#prefs.set(FED_KEY, this.#now());
    clearTimeout(this.#asking);
    clearTimeout(this.#next);
    this.wishEl.hidden = true;
    this.#wokeAt = this.#now();
    this.#body.stop();
    this.#body.show('stand');
    const food = this.#body.thing(FOODS[this.#kind], 'vt-pet-food', this.#body.bodyEl);
    await this.#body.play(food, [{ transform: 'translateY(-26px)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' });
    // Bite by bite.
    this.#body.play(this.#body.sheetEl, frames('blink', 'stand'), { duration: 240, iterations: 4 });
    await this.#body.play(food, [{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: 960, easing: 'steps(4, end)' });
    food.remove();
    this.#lovedAt = 0;
    await this.#love();
    this.#eating = false;
    if (this.awake) this.#soon(800);
  }

  // The notch's box takes another shape. What stands on it goes up or down with it, and in from
  // its edge.
  #carry(from, to, spring) {
    const reach = this.#reach, body = this.#body, { at } = body;
    if (Math.abs(at) > reach) {
      body.stop();
      body.place(Math.sign(at) * reach);
      body.keep(this.#motion.play(body.el, [{ transform: `translateX(${at}px)` }, { transform: `translateX(${body.at}px)` }], { spring }));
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
    clearTimeout(this.#showing);
    clearTimeout(this.#said);
    this.#rest();
    this.#island.carry(null);
    for (const off of this.#unsubs) off();
    this.#menu?.dispose();
    this.el.remove();
  }
}
