// A two finger swipe on a touchpad, read from its wheel events (issue #164). They say how far the
// fingers moved, but not when they came or left, and for a while after they left there are more
// of them, fading out. So one swipe makes one step, and what follows is ignored until it goes
// quiet, or gets clearly faster again: the next swipe.

const DECIDE_PX = 8;       // before it is clear whether it goes sideways
const STEP_PX = 70;        // sideways, to make a step
const REST_MS = 220;       // after a step, before going faster can mean a new swipe
const LINE_PX = 30;        // what a line is worth, for a wheel that counts in lines
export const QUIET_MS = 140;   // without movement: the fingers left

export class Swipe {
  #x = 0; #y = 0;
  #axis = null;            // 'x' or 'y' once it is clear
  #last = -Infinity;       // when it last moved
  #stepped = null;         // when it made its step, or null
  #slowest = 0;            // it has been since then

  // One wheel event. Returns { offset, step }: how far it has gone sideways, 0 when it is no
  // sideways swipe, and 1 or -1 on the event that makes a step.
  move({ deltaX, deltaY, deltaMode = 0 }, time) {
    const scale = deltaMode ? LINE_PX : 1;
    if (time - this.#last > QUIET_MS || this.#fasterAgain(Math.abs(deltaX * scale), time)) this.reset();
    this.#last = time;
    if (this.#stepped !== null) return { offset: 0, step: 0 };
    this.#x += deltaX * scale;
    this.#y += deltaY * scale;
    const x = Math.abs(this.#x), y = Math.abs(this.#y);
    if (!this.#axis && x + y >= DECIDE_PX) this.#axis = x > y * 1.2 ? 'x' : 'y';
    if (this.#axis !== 'x') return { offset: 0, step: 0 };
    if (x < STEP_PX) return { offset: this.#x, step: 0 };
    this.#stepped = time;
    return { offset: this.#x, step: Math.sign(this.#x) };
  }

  // Whether the movement so far is a sideways swipe, which must not scroll anything.
  get sideways() { return this.#axis === 'x'; }

  reset() {
    this.#x = this.#y = 0;
    this.#axis = this.#stepped = null;
    this.#last = -Infinity;
  }

  #fasterAgain(speed, time) {
    if (this.#stepped === null) return false;
    // The fingers may still be speeding up as the step is made.
    this.#slowest = time - this.#stepped < REST_MS ? speed : Math.min(this.#slowest, speed);
    return speed > this.#slowest * 2 + 6;
  }
}
