// The pet on the notch (issue #120): how hungry it is, what it does next and what is petting it.
// Pure; what it looks like is in src/ui/pet.mjs. It never comes to harm: a hungry pet only asks for
// something.

export const PET_NAMES = { cat: 'Cat', dog: 'Dog', fox: 'Fox', unicorn: 'Unicorn', frog: 'Frog', ghost: 'Ghost' };

const MINUTE = 60 * 1000, HOUR = 60 * MINUTE;
const HUNGRY_AFTER = 8 * HOUR;
const AWAKE = MINUTE;            // with nothing going on, it is asleep after this and costs nothing
const FOOTSTEP = 110;            // ms a pixel
const FAR = 36;                  // pixels it goes at once
const NEAR = 3;                  // for less it only turns round
const TRICKY = 0.12;             // how often it does a trick, once it knows one
const STROKE = 6;                // pixels back that make a stroke of the pointer
const STROKE_PAUSE = 800;        // ms without one, and the next starts anew

// fedAt: when it last ate, or 0 for a pet that never did.
export const isHungry = (fedAt, now) => now - fedAt > HUNGRY_AFTER;

// What it does next, as { kind: 'walk', to, ms }, { kind: 'sit' | 'turn' | 'bob', ms },
// { kind: 'trick' } or { kind: 'sleep' }.
//   at, reach       where it is, and how far it can go from the middle to either side, in pixels
//   awake           for how long it has been
//   music           something plays, to which it bobs
//   tricks          it knows some (pet-growth.mjs)
//   random()        0 to 1
export function nextMove({ at, reach, awake, music = false, tricks = false, random = Math.random }) {
  if (awake > AWAKE) return { kind: 'sleep' };
  const chance = random(), ms = Math.round(1500 + random() * 3500);
  if (music && chance < 0.6) return { kind: 'bob', ms };
  if (chance < 0.4) return { kind: 'sit', ms };
  if (tricks && chance > 1 - TRICKY) return { kind: 'trick' };
  const wish = Math.round((random() * 2 - 1) * reach);
  const to = Math.min(at + FAR, Math.max(at - FAR, wish)), steps = Math.abs(to - at);
  return steps < NEAR ? { kind: 'turn', ms } : { kind: 'walk', to, ms: steps * FOOTSTEP };
}

// Tells petting from passing by (issue #302): a stroke is each time a pointer over the pet turns
// back. It may go past the pet's sides on its way.
export class Strokes {
  #way = 0;      // -1 or 1 while it goes somewhere
  #far = 0;      // how far it got that way
  #last = 0;

  // The pointer is at x. Gives which way the stroke goes that has just begun, -1 or 1, or 0 for none.
  at(x, now) {
    if (now - this.#last > STROKE_PAUSE) { this.#way = 0; this.#far = x; }
    this.#last = now;
    const by = x - this.#far;
    if (!this.#way) {
      if (Math.abs(by) >= STROKE) { this.#way = Math.sign(by); this.#far = x; }
      return 0;
    }
    if (by * this.#way > 0) this.#far = x;
    if (by * this.#way > -STROKE) return 0;
    this.#way = -this.#way;
    this.#far = x;
    return this.#way;
  }
}
