// The tune of the first start (issue #390). Whoever goes through it plays it: each thing that is done
// is the next few notes, over a chord that changes with the chapter. All of it is in A major, as is
// what the sun on the page Day hums (src/ui/pages/tune.mjs). Notes are half tones above A3.

export const pitch = note => 220 * 2 ** (note / 12);

// The chord under each chapter, low and wide.
const CHORDS = {
  start: [-12, -5, 4, 11],
  hello: [-12, -5, 4, 11],
  look: [-15, -8, 0, 7],
  notch: [-19, -7, -3, 4],
  inside: [-10, -3, 4, 9],
  edges: [-17, -5, 2, 7],
  sound: [-12, -5, 4, 7],
  split: [-15, -3, 0, 7],
  notes: [-19, -7, 0, 4],
  settings: [-10, -3, 2, 5],
  yours: [-17, -5, -1, 7],
  ready: [-12, -5, 4, 12],
};
export const chordOf = chapter => CHORDS[chapter] ?? CHORDS.ready;

// What is played at each thing done, one after the other, and from the start again.
const PHRASES = ['7 12 16', '12 14 19', '16 19 21', '19 16 24', '9 12 16', '12 16 21', '14 16 23', '16 14 19', '7 14 16', '12 19 21', '16 21 24', '19 21 28']
  .map(phrase => phrase.split(' ').map(Number));
const APART_MS = 105;

// [{ note, at }], at in ms.
export const phrase = turn => PHRASES[turn % PHRASES.length].map((note, i) => ({ note, at: i * APART_MS }));

// A run up a scale without half steps, for many small things one after the other.
const SCALE = [0, 2, 4, 7, 9];
export const stepUp = turn => SCALE[turn % SCALE.length] + 12 * (Math.floor(turn / SCALE.length) % 3 - 1);

// How it opens and ends: up through the chord, two octaves and more.
export const RISE = [-12, -5, 0, 4, 7, 12, 16, 19, 24].map((note, i) => ({ note, at: i * 88 }));
