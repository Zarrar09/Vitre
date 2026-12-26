import test from 'node:test';
import assert from 'node:assert/strict';
import { PET_NAMES, Strokes, isHungry, nextMove } from '../src/core/pet.mjs';
import { PETS, FOODS, HEART } from '../src/ui/pet-sprites.mjs';
import { POSES, rowsOf, sheetSvg } from '../src/ui/pet-sheet.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

const HOUR = 60 * 60 * 1000;
const chances = (...list) => () => list.shift() ?? 0.5;

test('every pet has its poses and its food, drawn whole and in colours it has', () => {
  assert.deepEqual(Object.keys(PETS), Object.keys(PET_NAMES));
  assert.deepEqual(SCHEMA['notch.pet'].values, ['none', ...Object.keys(PETS)]);
  const drawn = [];
  for (const [kind, pet] of Object.entries(PETS)) {
    for (const pose of POSES) drawn.push([`${kind} ${pose}`, pet.colours, pet[pose], 16]);
    drawn.push([`what the ${kind} eats`, FOODS[kind].colours, FOODS[kind].picture, 8]);
  }
  drawn.push(['heart', HEART.colours, HEART.picture, 8]);
  for (const [name, colours, picture, size] of drawn) {
    const rows = rowsOf(picture);
    assert.equal(rows.length, size, `${name}: rows`);
    for (const row of rows) {
      assert.equal(row.length, size, `${name}: ${row}`);
      for (const letter of row) assert.ok(letter === '.' || colours[letter], `${name}: no colour ${letter}`);
    }
  }
  for (const [kind, pet] of Object.entries(PETS)) for (const pose of ['stand', 'blink', 'sleep']) assert.match(rowsOf(pet[pose]).at(-1), /o/, `${kind} ${pose} stands on the last row`);
});

test('a sheet has the pictures side by side, a path for each colour', () => {
  const svg = sheetSvg({ a: '#111111', b: '#222222' }, ['aab\n.b.\n...', 'b..\n...\n..a']);
  assert.match(svg, /viewBox="0 0 6 3"/);
  assert.match(svg, /<path fill="#111111" d="M0 0h2v1h-2zM5 2h1v1h-1z"\/>/);
  assert.match(svg, /<path fill="#222222" d="M2 0h1v1h-1zM1 1h1v1h-1zM3 0h1v1h-1z"\/>/);
});

test('it is hungry when it has not eaten for long, or never has', () => {
  const now = 1000 * HOUR;
  assert.equal(isHungry(0, now), true);
  assert.equal(isHungry(now - HOUR, now), false);
  assert.equal(isHungry(now - 9 * HOUR, now), true);
});

test('it falls asleep when nothing goes on', () => {
  assert.deepEqual(nextMove({ at: 0, reach: 5, awake: 61000 }), { kind: 'sleep' });
  assert.notEqual(nextMove({ at: 0, reach: 5, awake: 1000 }).kind, 'sleep');
});

test('it walks no further than its place goes, nor too far at once', () => {
  assert.deepEqual(nextMove({ at: 0, reach: 5, awake: 0, random: chances(0.9, 0, 1) }), { kind: 'walk', to: 5, ms: 550 });
  assert.equal(nextMove({ at: 0, reach: 5, awake: 0, random: chances(0.9, 0, 0.55) }).kind, 'turn', 'too near to walk to');
  assert.equal(nextMove({ at: -20, reach: 120, awake: 0, random: chances(0.9, 0, 1) }).to, 16);
  assert.equal(nextMove({ at: 0, reach: 0, awake: 0, random: chances(0.9) }).kind, 'turn', 'no room at all');
});

test('it bobs to music', () => {
  assert.equal(nextMove({ at: 0, reach: 5, awake: 0, music: true, random: chances(0.3) }).kind, 'bob');
  assert.equal(nextMove({ at: 0, reach: 5, awake: 0, random: chances(0.3) }).kind, 'sit');
});

test('a pointer that goes back and forth pets it, one that passes does not (issue #302)', () => {
  const go = (...xs) => { const strokes = new Strokes(); return xs.map((x, i) => strokes.at(x, 5000 + i * 30)); };
  assert.deepEqual(go(0, 8, 16, 24, 32), [0, 0, 0, 0, 0], 'on its way');
  assert.deepEqual(go(0, 8, 16, 10, 2, 9, 1), [0, 0, 0, -1, 0, 1, -1]);
  assert.deepEqual(go(0, 8, 16, 14, 12, 15, 18), [0, 0, 0, 0, 0, 0, 0], 'an unsteady hand');
  const strokes = new Strokes();
  for (const [x, now] of [[0, 5000], [10, 5030]]) strokes.at(x, now);
  assert.equal(strokes.at(0, 6000), 0, 'a pause between them starts anew');
});
