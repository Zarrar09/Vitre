// Rows that slide to their new places when their list changes: where they were, where they are,
// and transforms in between. A list can change many times before it is drawn, as when three
// hundred tabs close at once, so it is measured once before the first change and once after the
// last, and only the rows someone can see are moved (issue #201).

// Rows just outside the window slide too, so those that come into it have somewhere to come from.
const AROUND = 200;
const FROM_THE_SIDE = { frames: [{ opacity: 0, transform: 'translateX(-12px) scale(0.96)' }, { opacity: 1, transform: 'none' }], spring: 'snappy' };

export class RowGlide {
  #area; #rows; #motion; #win; #arrival;
  #before = null;          // row -> { parent, box }, from the first change until it is drawn
  #arrived = new Set();

  // area: the element the rows are somewhere in. rows: a selector for them. arrival: the frames
  // and the spring a new one comes in with.
  constructor({ area, rows, motion, arrival = FROM_THE_SIDE }) {
    this.#area = area;
    this.#arrival = arrival;
    this.#rows = rows;
    this.#motion = motion;
    this.#win = area.ownerDocument.defaultView;
  }

  // Call before each change to the rows.
  hold() {
    if (this.#before) return;
    this.#before = this.#motion.effective === 'full' ? this.#inView() : new Map();
    this.#win.requestAnimationFrame(() => this.#play());
  }

  // A row that was not there before.
  arrive(row) { this.#arrived.add(row); }

  // Another list altogether is shown, which comes in in its own way.
  drop() {
    this.#before = null;
    this.#arrived.clear();
  }

  #inView() {
    const { innerWidth, innerHeight } = this.#win, seen = new Map();
    for (const row of this.#area.querySelectorAll(this.#rows)) {
      const box = row.getBoundingClientRect();
      if (box.right > 0 && box.left < innerWidth && box.bottom > -AROUND && box.top < innerHeight + AROUND) seen.set(row, { parent: row.parentElement, box });
    }
    return seen;
  }

  #play() {
    const before = this.#before, arrived = this.#arrived;
    if (!before) return;
    this.#before = null;
    this.#arrived = new Set();
    if (this.#motion.effective === 'off' || !(before.size || arrived.size)) return;
    for (const [row, { parent, box }] of this.#inView()) {
      if (arrived.has(row)) {
        this.#motion.animate(row, this.#arrival.frames, { spring: this.#arrival.spring });
        continue;
      }
      const old = before.get(row);
      if (old?.parent !== parent) continue;
      const dx = old.box.left - box.left, dy = old.box.top - box.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      this.#motion.animate(row, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { spring: 'snappy' });
    }
  }
}
