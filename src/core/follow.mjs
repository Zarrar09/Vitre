// Numbers on springs that go after a target that may move itself: from where they are and as fast as
// they are going, so a change of mind halfway never shows as a jump.

const STEP = 1 / 240;     // seconds
const LONGEST = 0.064;    // a window that was busy goes on from there, and does not catch up
const NEAR = 0.05, SLOW = 0.5;

export class Follower {
  #stiffness; #damping;
  #at = null;
  #speed = {};

  constructor({ stiffness = 170, damping = 24 } = {}) {
    this.#stiffness = stiffness;
    this.#damping = damping;
  }

  get at() { return this.#at; }

  jump(to) {
    this.#at = { ...to };
    this.#speed = Object.fromEntries(Object.keys(to).map(key => [key, 0]));
    return this.#at;
  }

  // One frame of ms towards the target. The first one is there at once.
  step(to, ms) {
    if (!this.#at) return this.jump(to);
    const at = this.#at, speed = this.#speed;
    for (const key of Object.keys(to)) {
      let x = at[key] ?? to[key], v = speed[key] ?? 0;
      for (let left = Math.min(ms / 1000, LONGEST); left > 0; left -= STEP) {
        const dt = Math.min(STEP, left);
        v += (this.#stiffness * (to[key] - x) - this.#damping * v) * dt;
        x += v * dt;
      }
      const rests = Math.abs(to[key] - x) < NEAR && Math.abs(v) < SLOW;
      at[key] = rests ? to[key] : x;
      speed[key] = rests ? 0 : v;
    }
    return at;
  }
}
