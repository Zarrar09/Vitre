// Springs an element's box from one size to another (issue #130): the notch growing into its
// column, a card growing out of the notch. Width, height and the vertical offset each have
// their own spring, and a change of mind halfway takes over from where the box is and from
// how fast it is going, so the shape never stops or jumps.

import { SPRINGS, sampleSpring } from '../core/motion.mjs';

const MIN_MOVE = 0.5;     // pixels
const STYLE = {
  width: v => ({ width: `${v}px` }),
  height: v => ({ height: `${v}px` }),
  y: v => ({ translate: `0px ${v}px` }),
};

export class SpringBox {
  #el; #motion;
  #runs = new Map();      // property -> { anim, from, to, spring } while it moves
  #at = new Map();        // property -> where it is, or is going
  #rider = null;

  constructor(el, motion = null) {
    this.#el = el;
    this.#motion = motion;
  }

  // rider(from, to, spring): told when the box goes up or down, for what stands on it; or null.
  carry(rider) { this.#rider = rider; }

  // Where a property is now, and its speed in pixels a second.
  now(prop) {
    const run = this.#runs.get(prop);
    const done = run?.anim.effect?.getComputedTiming?.().progress;
    if (done == null) return this.#at.has(prop) ? { value: this.#at.get(prop), speed: 0 } : null;
    const value = run.from + (run.to - run.from) * done;
    const { v } = sampleSpring(run.spring, Number(run.anim.currentTime) || 0);
    return { value, speed: this.#motion.effective === 'full' ? (run.to - run.from) * v : 0 };
  }

  // Springs to a target such as { width, height }. from: where to start instead of where the
  // box is, for a box that takes over from another one.
  to(target, { from = {}, spring = 'island' } = {}) {
    for (const [prop, to] of Object.entries(target)) {
      const start = prop in from ? { value: from[prop], speed: 0 } : this.now(prop) ?? { value: to, speed: 0 };
      this.#runs.get(prop)?.anim.cancel();
      this.#runs.delete(prop);
      this.#at.set(prop, to);
      // The style is where the box ends up; the animation only plays over it.
      if (prop === 'y') this.#el.style.translate = to ? STYLE.y(to).translate : '';
      else this.#el.style[prop] = `${to}px`;
      const way = to - start.value;
      const velocity = Math.max(-24, Math.min(24, Math.round((start.speed / (way || 1)) * 2) / 2));
      const shape = { ...SPRINGS[spring], velocity };
      if (prop === 'y') this.#rider?.(start.value, to, shape);
      if (Math.abs(way) < MIN_MOVE || !this.#motion) continue;
      const anim = this.#motion.play(this.#el, [STYLE[prop](start.value), STYLE[prop](to)], { spring: shape });
      if (!anim) continue;
      const run = { anim, from: start.value, to, spring: shape };
      this.#runs.set(prop, run);
      anim.finished.then(() => { if (this.#runs.get(prop) === run) this.#runs.delete(prop); }, () => {});
    }
  }

  get moving() { return this.#runs.size > 0; }

  // Forgets where the box was, so the next move starts from what it is given.
  reset() {
    for (const { anim } of this.#runs.values()) anim.cancel();
    this.#runs.clear();
    this.#at.clear();
  }
}
