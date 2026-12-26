// How fast a file came in, along how much of it there is (issue #363): the speed at each step of the
// way, so that one picture shows how fast and how far. Of a file whose size nobody told, it has the
// last speeds one after the other.

const STEPS = 96;

export class SpeedTrail {
  #speeds = [];
  part = null;             // how far it is, 0 to 1, or null while the size is not known

  // part: as above. speed: in bytes a second.
  add(part, speed) {
    if (part === null) {
      this.#speeds.push(speed);
      if (this.#speeds.length > STEPS) this.#speeds.shift();
      return;
    }
    if (this.part === null) this.#speeds.length = 0;   // the size came in late: what was, had no place
    // What it jumped over since the last time came in at this speed.
    const to = Math.min(STEPS - 1, Math.floor(part * STEPS));
    const from = this.part === null || part < this.part ? 0 : Math.min(to, this.#speeds.length);
    this.#speeds.length = Math.min(this.#speeds.length, to + 1);
    for (let step = from; step <= to; step++) this.#speeds[step] = speed;
    this.part = part;
  }

  // Its line: count heights from 0 to 1 at even distances, from the start to where it is now. The
  // fastest there was is 1, and what lies between two steps is taken from both.
  heights(count) {
    const speeds = this.#speeds, top = Math.max(...speeds, 1), last = speeds.length - 1;
    return Array.from({ length: count }, (_, i) => {
      if (last < 0) return 0;
      const at = (i / (count - 1)) * last, step = Math.floor(at), rest = at - step;
      const here = around(speeds, step), next = around(speeds, Math.min(last, step + 1));
      return (here + (next - here) * rest) / top;
    });
  }
}

// A speed with its neighbours, since one alone jumps about.
function around(speeds, step) {
  let sum = 0, count = 0;
  for (let i = Math.max(0, step - 2); i <= Math.min(speeds.length - 1, step + 2); i++) { sum += speeds[i]; count++; }
  return sum / count;
}
