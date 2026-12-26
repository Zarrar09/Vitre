// The run of the pet over notches, for whoever waits a moment (issue #333): what is where, and what
// hits what. It draws nothing and has no clock of its own: src/ui/notch-run.mjs steps it and shows it.
//
// Lengths are in pixels of the strip, times in seconds, heights from the shelf up.

import { Emitter } from './emitter.mjs';

export const PET = { x: 56, size: 48 };
export const FOOD = 24;
export const NOTCH = { width: 20, low: 30, high: 56 };
const EDGE = 9;                   // of the pet's picture, where there is mostly nothing
const JUMP = { height: 104, time: 0.64 };
const GRAVITY = (8 * JUMP.height) / JUMP.time ** 2, LIFT = (GRAVITY * JUMP.time) / 2;
const CUT = 0.45;                 // of the way up that is left when the key is let go
const SPEED = { first: 270, most: 640, more: 7 };
const EARLY = 0.12;               // a press this long before the ground still counts
const STEP = 1 / 120, LONGEST = 1 / 20;

const spread = (random, low, high) => low + random() * (high - low);

export class NotchRun {
  #random; #pressed = 0; #gap = 0; #nextId = 1;
  #events = new Emitter('jump', 'passed', 'caught', 'over');
  state = 'waiting';              // 'running' or 'over' after that
  things = [];                    // { id, kind: 'notch' or 'food', x, y, width, height, passed }
  score = 0; y = 0; #up = 0;
  #time = 0;

  // width: of the strip, which may be another one for the next run. random: 0 to 1.
  constructor({ width, random = Math.random }) {
    this.width = width;
    this.#random = random;
  }

  on(type, fn) { return this.#events.on(type, fn); }

  get speed() { return Math.min(SPEED.most, SPEED.first + SPEED.more * this.#time); }
  get isUp() { return this.y > 0 || this.#up > 0; }

  // A press: begins, begins again, or jumps.
  press() {
    if (this.state !== 'running') { this.#begin(); return; }
    this.#pressed = EARLY;
    this.#jump();
  }
  // Let go: a short press is a low jump.
  release() { if (this.#up > LIFT * CUT) this.#up = LIFT * CUT; }

  #begin() {
    Object.assign(this, { state: 'running', things: [], score: 0, y: 0 });
    this.#up = this.#time = this.#pressed = 0;
    this.#gap = this.width * 0.7;
  }

  #jump() {
    if (this.isUp || !this.#pressed) return;
    this.#pressed = 0;
    this.#up = LIFT;
    this.#events.emit('jump');
  }

  // seconds: since the last time. A long pause, as after another tab, is not made up for.
  step(seconds) {
    for (let left = Math.min(seconds, LONGEST); left > 0 && this.state === 'running'; left -= STEP) this.#move(Math.min(left, STEP));
  }

  #move(time) {
    const by = this.speed * time;
    this.#time += time;
    this.y += this.#up * time;
    this.#up -= GRAVITY * time;
    if (this.y <= 0) { this.y = 0; this.#up = 0; this.#jump(); }
    this.#pressed = Math.max(0, this.#pressed - time);
    for (const thing of this.things) thing.x -= by;
    this.things = this.things.filter(({ x, width }) => x + width > 0);
    this.#gap -= by;
    if (this.#gap <= 0) this.#comes();
    this.#meet();
  }

  // The next notch, now and then two, and food on the way to it. There is always room to land and
  // to jump again.
  #comes() {
    const { speed } = this, random = this.#random, height = spread(random, NOTCH.low, NOTCH.high);
    const isPair = this.#time > 12 && random() < 0.25, land = speed * JUMP.time;
    this.#add('notch', { x: this.width, y: 0, width: NOTCH.width, height });
    if (isPair) this.#add('notch', { x: this.width + NOTCH.width + 4, y: 0, width: NOTCH.width, height: spread(random, NOTCH.low, height) });
    this.#gap = land + spread(random, 0.4, 1.3) * speed;
    if (random() < 0.6) this.#add('food', { x: this.width + this.#gap / 2 + NOTCH.width, y: random() < 0.5 ? 4 : spread(random, 56, 84), width: FOOD, height: FOOD });
  }

  #add(kind, box) { this.things.push({ id: this.#nextId++, kind, passed: false, ...box }); }

  #meet() {
    const left = PET.x + EDGE, right = PET.x + PET.size - EDGE;
    for (const thing of [...this.things]) {
      const beside = thing.x >= right || thing.x + thing.width <= left;
      if (thing.kind === 'food') {
        if (beside || this.y >= thing.y + thing.height || this.y + PET.size - EDGE <= thing.y) continue;
        this.things.splice(this.things.indexOf(thing), 1);
        this.score++;
        this.#events.emit('caught', thing);
      } else if (!beside && this.y < thing.height - 4) {
        this.state = 'over';
        this.#events.emit('over');
        return;
      } else if (!thing.passed && thing.x + thing.width <= left) {
        thing.passed = true;
        this.score++;
        this.#events.emit('passed', thing);
      }
    }
  }
}
