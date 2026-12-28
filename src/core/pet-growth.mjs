// What a pet learns with time (issue #382). It grows by each day it was there, and once more by each day
// somebody fed or stroked it, and every now and then that is a new trick. Nothing is ever taken away:
// after a long absence it goes on where it was. Each kind of pet learns for itself.
//
// Pure but for the prefs. How a trick looks is in src/ui/pet-tricks.mjs, by the same names.

import { Emitter } from './emitter.mjs';

export const TRICKS = {
  spin: 'Spin', catch: 'Catch', roll: 'Roll over', flip: 'Somersault',
  pounce: 'Pounce', shake: 'Shake', dive: 'Dive', sparkle: 'Sparkle', leap: 'Big leap', vanish: 'Vanish',
};
const OWN = { cat: 'pounce', dog: 'shake', fox: 'dive', unicorn: 'sparkle', frog: 'leap', ghost: 'vanish' };
// How grown it is for the first trick, the second and so on. The first comes on the day somebody is
// nice to it, the last after two weeks or a month.
const GROWN = [2, 5, 9, 16, 26];

const KEY = 'state.petGrowth';
const NEW = { day: '', cared: false, grown: 0, shown: 0 };

// What a pet can learn, in that order. The one only its kind has is in the middle.
export const tricksOf = kind => (OWN[kind] ? ['spin', 'catch', OWN[kind], 'roll', 'flip'] : []);

export const dayOf = now => { const d = new Date(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

const whole = n => (Number.isInteger(n) && n > 0 ? n : 0);
const read = value => ({ day: typeof value?.day === 'string' ? value.day : '', cared: value?.cared === true, grown: whole(value?.grown), shown: whole(value?.shown) });

// That pet, having been there on a day, and cared for. The same one when that day is counted.
export function grow(pet, day, cared = false) {
  const today = pet.day === day ? pet : { ...pet, day, cared: false, grown: pet.grown + 1 };
  return cared && !today.cared ? { ...today, cared: true, grown: today.grown + 1 } : today;
}

export const knows = grown => GROWN.filter(at => grown >= at).length;

export class PetGrowth {
  #prefs; #now; #events = new Emitter('change');

  constructor({ prefs, now = Date.now }) {
    this.#prefs = prefs;
    this.#now = now;
  }

  // Something was learned or shown, by the pet of that kind.
  on(fn) { return this.#events.on('change', fn); }

  #read(kind) { return read(this.#prefs.get(KEY, {})?.[kind] ?? NEW); }
  #write(kind, pet) { this.#prefs.set(KEY, { ...this.#prefs.get(KEY, {}), [kind]: pet }); }

  // The tricks it can do, in the order it learned them.
  known(kind) { return tricksOf(kind).slice(0, knows(this.#read(kind).grown)); }

  // The first it can do and has not shown yet, or null.
  fresh(kind) { return this.known(kind)[this.#read(kind).shown] ?? null; }

  // It was there today. cared: and somebody was nice to it.
  lives(kind, { cared = false } = {}) {
    if (!OWN[kind]) return;
    const was = this.#read(kind), is = grow(was, dayOf(this.#now()), cared);
    if (is === was) return;
    this.#write(kind, is);
    if (knows(is.grown) > knows(was.grown)) this.#events.emit('change', kind);
  }

  // It showed the one that was fresh.
  showed(kind) {
    const pet = this.#read(kind);
    this.#write(kind, { ...pet, shown: pet.shown + 1 });
    this.#events.emit('change', kind);
  }
}
