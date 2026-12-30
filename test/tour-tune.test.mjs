import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chordOf, phrase, pitch, RISE, stepUp } from '../src/core/tour-tune.mjs';

// The steps of A major, which all of it is in.
const MAJOR = new Set([0, 2, 4, 5, 7, 9, 11]);
const fits = note => MAJOR.has(((note % 12) + 12) % 12);

test('every note is in the scale, and none is shrill or too low to hear', () => {
  const notes = [...Array.from({ length: 24 }, (_, i) => phrase(i)).flat(), ...RISE].map(({ note }) => note).concat(Array.from({ length: 40 }, (_, i) => stepUp(i)));
  for (const note of notes) assert.ok(fits(note) && pitch(note) >= 100 && pitch(note) <= 1400, `${note}`);
  for (const name of ['start', 'hello', 'look', 'notch', 'inside', 'edges', 'sound', 'split', 'notes', 'settings', 'yours', 'ready']) {
    const chord = chordOf(name);
    assert.ok(chord.length === 4 && chord.every(note => fits(note) && pitch(note) >= 65), `${name} ${chord}`);
  }
});

test('what is done one after the other does not sound the same', () => {
  for (let i = 0; i < 24; i++) assert.notDeepEqual(phrase(i), phrase(i + 1));
});
