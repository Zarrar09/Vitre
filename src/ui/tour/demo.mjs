// Does a task for someone who asked to be shown it (issue #361): the drawn pointer makes the move, or
// the keys go down, and what that does is done in that moment. So it is seen what it takes, and not
// only what comes of it.

const BREATH_MS = 750;     // between two moves
const LATEST_MS = 5500;    // it is done by then, also with nowhere to point at
const ECHO_MS = 1800;      // what was done may take this long to be seen

export class Demo {
  #pointer;
  #parts = null;           // { how, show } while it is on
  #move = null;            // the one that is on its way, or null between two
  #nextAt = 0;             // when the next one begins
  #latest = 0;
  #doneAt = -Infinity;
  #now = 0;

  constructor(pointer) { this.#pointer = pointer; }

  // From the first move until it can be seen what came of it.
  get isOn() { return !!this.#parts || this.#now - this.#doneAt < ECHO_MS; }

  // how(): what to show now, { gesture, caps }, either of them null. show(): does it, and gives
  // 'more' when there is another move to it.
  start(now, { how, show }) {
    this.#parts = { how, show };
    this.#move = null;
    this.#now = this.#nextAt = now;
  }

  stop() {
    this.#parts = this.#move = null;
    this.#doneAt = -Infinity;
  }

  // One frame.
  step(now) {
    this.#now = now;
    if (!this.#parts) return;
    if (this.#move) { if (now > this.#latest) this.#act(); }
    else if (now >= this.#nextAt) this.#begin();
  }

  #begin() {
    const move = this.#move = {}, act = () => { if (this.#move === move) this.#act(); };
    this.#latest = this.#now + LATEST_MS;
    const { gesture, caps } = this.#parts.how();
    if (gesture) this.#pointer.play(gesture, act);
    else if (caps) caps.once(act);
    else act();
  }

  #act() {
    this.#move = null;
    if (this.#parts.show() === 'more') { this.#nextAt = this.#now + BREATH_MS; return; }
    this.#parts = null;
    this.#doneAt = this.#now;
  }
}
