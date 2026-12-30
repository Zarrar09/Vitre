// Whether the keys of a shortcut were pressed, however somebody presses them (issue #390): all
// together, one after the other, or on the screen. The tour takes any of these, as a key that
// does nothing is the end of it for someone new.

const KEPT_MS = 2500;      // a key that was let go still counts for this long

export class KeyTries {
  #rounds;
  #until = new Map();      // key -> how long it counts

  // rounds: lists of keys, any of which is the shortcut.
  constructor(rounds) { this.#rounds = rounds; }

  // These are down now. True when that makes a round whole, which then begins anew.
  press(keys, now, keptMs = KEPT_MS) {
    for (const key of keys) this.#until.set(key, now + keptMs);
    const whole = this.#rounds.some(round => !this.#missing(round, now).length);
    if (whole) this.#until.clear();
    return whole;
  }

  // What the round that is nearest to it still needs, or nothing while none has begun.
  missing(now) {
    const begun = this.#rounds.map(round => this.#missing(round, now)).filter((left, i) => left.length < this.#rounds[i].length);
    return begun.reduce((least, left) => (left.length < least.length ? left : least), begun[0] ?? []);
  }

  #missing(round, now) { return round.filter(key => !(this.#until.get(key) >= now)); }
}
