// The pet on the notch (issue #120): how hungry it is and what it does next. Pure; what it looks
// like is in src/ui/pet.mjs. It never comes to harm: a hungry pet only asks for something.

export const PET_NAMES = { cat: 'Cat', dog: 'Dog', fox: 'Fox', unicorn: 'Unicorn', frog: 'Frog', ghost: 'Ghost' };

const MINUTE = 60 * 1000, HOUR = 60 * MINUTE;
const HUNGRY_AFTER = 8 * HOUR;
const AWAKE = MINUTE;            // with nothing going on, it is asleep after this and costs nothing
const FOOTSTEP = 110;            // ms a pixel
const FAR = 36;                  // pixels it goes at once
const NEAR = 3;                  // for less it only turns round

// fedAt: when it last ate, or 0 for a pet that never did.
export const isHungry = (fedAt, now) => now - fedAt > HUNGRY_AFTER;

// What it does next, as { kind: 'walk', to, ms }, { kind: 'sit' | 'turn' | 'bob', ms } or { kind: 'sleep' }.
//   at, reach       where it is, and how far it can go from the middle to either side, in pixels
//   awake           for how long it has been
//   music           something plays, to which it bobs
//   random()        0 to 1
export function nextMove({ at, reach, awake, music = false, random = Math.random }) {
  if (awake > AWAKE) return { kind: 'sleep' };
  const chance = random(), ms = Math.round(1500 + random() * 3500);
  if (music && chance < 0.6) return { kind: 'bob', ms };
  if (chance < 0.4) return { kind: 'sit', ms };
  const wish = Math.round((random() * 2 - 1) * reach);
  const to = Math.min(at + FAR, Math.max(at - FAR, wish)), steps = Math.abs(to - at);
  return steps < NEAR ? { kind: 'turn', ms } : { kind: 'walk', to, ms: steps * FOOTSTEP };
}
