// Whether the pointer is asking for the sidebar (issue #153). It asks by being pushed at the
// window's edge: that counts the moment it touches the edge or goes past it, however fast it
// came. Resting close to the edge counts too, a little later. Passing along the edge on the way
// somewhere, or holding a button down, does not.
//
// It is fed where the pointer is and covers nothing, so the page keeps its own edge.

const NEAR_PX = 12;      // this close to the edge is at the edge
const TOUCH_PX = 2;      // this close is up against it
const REST_MS = 120;
const DRIFT_PX = 8;      // moved further along the edge than this is not resting

export class EdgeReach {
  #onReach; #wait; #cancel;
  #last = null;          // where the pointer was, while it is near
  #rest = null;          // { timer, y } while it rests

  // onReach(y): it was asked for at height y. wait, cancel: timers, for the tests.
  constructor(onReach, { wait = (fn, ms) => setTimeout(fn, ms), cancel = id => clearTimeout(id) } = {}) {
    this.#onReach = onReach;
    this.#wait = wait;
    this.#cancel = cancel;
  }

  static near(distance) { return distance <= NEAR_PX; }

  // distance: pixels from the edge. held: a button is down.
  move({ distance, y, held = false }) {
    const last = this.#last;
    this.#last = { distance, y };
    if (held || distance > NEAR_PX) { this.#stop(); return; }
    const inward = last ? last.distance - distance : 0;
    if (distance <= TOUCH_PX && inward > Math.abs(y - last?.y) / 2) { this.#reach(y); return; }
    if (this.#rest && Math.abs(y - this.#rest.y) <= DRIFT_PX) return;
    this.#stop();
    this.#rest = { y, timer: this.#wait(() => this.#reach(y), REST_MS) };
  }

  // The pointer left the window. past: over this edge, and not another one.
  leave({ past, y, held = false }) {
    const came = this.#last;
    this.reset();
    if (past && came && !held) this.#onReach(y);
  }

  #reach(y) {
    this.reset();
    this.#onReach(y);
  }

  #stop() {
    if (this.#rest) this.#cancel(this.#rest.timer);
    this.#rest = null;
  }

  reset() {
    this.#stop();
    this.#last = null;
  }
}
