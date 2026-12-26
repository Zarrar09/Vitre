// Motion engine: damped springs turned into Web Animations keyframes,
// plus one global switch (full, reduced, off) that every animation obeys.

export const SPRINGS = {
  snappy: { stiffness: 420, damping: 34, mass: 1 },
  gentle: { stiffness: 170, damping: 24, mass: 1 },
  // For large panels like the sidebar (issue #118): a third softer start than snappy, settled
  // in under half a second, and an overshoot of a tenth of a pixel, too small to see.
  glide: { stiffness: 240, damping: 27, mass: 1 },
  bouncy: { stiffness: 320, damping: 16, mass: 1 },
  droplet: { stiffness: 380, damping: 24, mass: 1 },
  // The notch changing shape (issue #130): a soft start, a small overshoot and no visible stop.
  // Folding is a little quicker and does not overshoot. Both run to a thousandth, since the
  // last step of a tall column at the usual precision would be a jump of more than a pixel.
  island: { stiffness: 224, damping: 23, mass: 1, epsilon: 0.001 },
  islandFold: { stiffness: 300, damping: 33, mass: 1, epsilon: 0.001 },
  // Small things popping in: a tile, a tick.
  pop: { stiffness: 340, damping: 22, mass: 1 },
};

// Simulates a spring from 0 to 1 and returns the sampled progress and its duration.
// Uses semi implicit Euler at a fixed step, which is stable for these ranges.
export function solveSpring({ stiffness = 170, damping = 24, mass = 1, velocity = 0 } = {}, { step = 1 / 120, maxMs = 2000, epsilon = 0.004 } = {}) {
  let x = 0, v = velocity, t = 0;
  const samples = [0];
  const every = Math.max(1, Math.round((1 / 60) / step));
  let i = 0;
  while (t * 1000 < maxMs) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * step;
    x += v * step;
    t += step;
    if (++i % every === 0) samples.push(x);
    if (Math.abs(x - 1) < epsilon && Math.abs(v) < epsilon) break;
  }
  samples.push(1);
  return { samples, duration: Math.round(t * 1000) };
}

// Where a spring is after a time: its progress, and its speed in lengths a second. Lets a new
// animation take over from one that is still running without losing its speed.
export function sampleSpring({ stiffness = 170, damping = 24, mass = 1, velocity = 0 } = {}, ms, step = 1 / 120) {
  let x = 0, v = velocity;
  for (let t = 0; t + step / 2 < ms / 1000; t += step) {
    v += ((-stiffness * (x - 1) - damping * v) / mass) * step;
    x += v * step;
  }
  return { x, v };
}

const cache = new Map();

// CSS linear() easing that reproduces the spring curve. Cached per preset.
export function springEasing(spring) {
  const key = JSON.stringify(spring);
  let hit = cache.get(key);
  if (!hit) {
    const { samples, duration } = solveSpring(spring, { epsilon: spring.epsilon });
    const pts = samples.map(s => +s.toFixed(4));
    hit = { easing: `linear(${pts.join(', ')})`, duration };
    cache.set(key, hit);
  }
  return hit;
}

// A box that grows moves too: what is in it would be in its place before the box is around it.
const MOVEMENT = new Set(['transform', 'translate', 'scale', 'rotate', 'offsetDistance', 'width', 'height']);

export class Motion {
  #mode = 'full';
  #speed = 1;
  #systemReduced = false;
  #supportsLinear;
  #listeners = new Set();
  #mq = null;
  #onMq = null;

  constructor({ mode = 'full', speed = 1, matchMedia = globalThis.matchMedia, supportsLinear } = {}) {
    this.#mode = mode;
    this.#speed = speed;
    const mq = matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq) {
      this.#systemReduced = mq.matches;
      this.#mq = mq;
      this.#onMq = e => this.#change(() => { this.#systemReduced = e.matches; });
      mq.addEventListener?.('change', this.#onMq);
    }
    this.#supportsLinear = supportsLinear ?? (globalThis.CSS?.supports?.('animation-timing-function', 'linear(0, 1)') ?? false);
  }

  // Runs fn and tells listeners if the effective mode changed.
  #change(fn) {
    const before = this.effective;
    fn();
    if (this.effective !== before) for (const l of [...this.#listeners]) l(this.effective);
  }

  // fn(effective) whenever the mode in effect changes, from the setting or from the OS.
  onChange(fn) { this.#listeners.add(fn); return () => this.#listeners.delete(fn); }

  dispose() {
    this.#mq?.removeEventListener?.('change', this.#onMq);
    this.#listeners.clear();
  }

  set mode(m) { this.#change(() => { this.#mode = m; }); }
  get mode() { return this.#mode; }
  set speed(s) { this.#speed = Math.min(4, Math.max(0.25, s)); }
  get speed() { return this.#speed; }

  // The mode actually in effect after the OS preference is taken into account.
  get effective() {
    if (this.#mode === 'off') return 'off';
    if (this.#mode === 'reduced' || this.#systemReduced) return 'reduced';
    return 'full';
  }

  // The same motion with a switch of its own: off while on() says so.
  behind(on) {
    const motion = this;
    return {
      get effective() { return on() ? motion.effective : 'off'; },
      play: (...args) => (on() ? motion.play(...args) : null),
      animate: (...args) => (on() ? motion.animate(...args) : Promise.resolve()),
    };
  }

  // Timing for a spring preset, scaled by speed. Returns null when motion is off.
  timing(preset = 'gentle', speed = 1) {
    const eff = this.effective;
    if (eff === 'off') return null;
    if (eff === 'reduced') return { duration: 120, easing: 'ease-out' };
    const spring = typeof preset === 'string' ? SPRINGS[preset] ?? SPRINGS.gentle : preset;
    const { easing, duration } = springEasing(spring);
    return {
      duration: Math.round(duration / (this.#speed * speed)),
      easing: this.#supportsLinear ? easing : 'cubic-bezier(0.22, 1, 0.36, 1)',
    };
  }

  // Keyframes adjusted for the mode. Reduced motion keeps opacity changes and drops movement.
  keyframes(frames) {
    if (this.effective !== 'reduced') return frames;
    const kept = frames.map(f => Object.fromEntries(Object.entries(f).filter(([k]) => !MOVEMENT.has(k))));
    return kept.some(f => Object.keys(f).some(k => k !== 'offset' && k !== 'easing')) ? kept : null;
  }

  // Animate an element. Always resolves, even when motion is off.
  // speed multiplies the global speed for this one animation.
  animate(el, frames, opts) {
    return this.play(el, frames, opts)?.finished.catch(() => {}) ?? Promise.resolve();
  }

  // The same, returning the Animation itself, or null when nothing is to move.
  play(el, frames, { spring = 'gentle', delay = 0, fill = 'none', speed = 1 } = {}) {
    const timing = this.timing(spring, speed);
    const kf = timing && this.keyframes(frames);
    if (!timing || !kf || typeof el.animate !== 'function') return null;
    return el.animate(kf, { ...timing, delay: this.effective === 'reduced' ? 0 : delay / (this.#speed * speed), fill });
  }
}
