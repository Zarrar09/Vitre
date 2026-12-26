// How long the tour stays at what was just done, before it goes on by itself (issue #361): as long as
// it takes to read what is said, counted only while nobody touches anything. So who is still trying
// something out is not hurried, and who only watches is not left waiting.

const LOOK_MS = 2800;       // to see what happened, before reading
const WORD_MS = 310;        // a slow reader's
const POINT_MS = 550;       // one more thing in a list, with its icon
const MOST_MS = 12000;
const TOUCHED_MS = 900;     // this long after the last touch it counts again

export function readingTime(text = '', points = 0) {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(MOST_MS, LOOK_MS + words * WORD_MS + points * POINT_MS);
}

export class Rest {
  #all; #left;

  constructor(ms) { this.#all = this.#left = ms; }

  get isOver() { return this.#left <= 0; }
  // How much of it is over, 0 to 1.
  get part() { return 1 - this.#left / this.#all; }

  // One frame of ms. untouched: how long nobody has touched anything.
  step(ms, untouched = Infinity) { if (untouched >= TOUCHED_MS) this.#left = Math.max(0, this.#left - ms); }
}
