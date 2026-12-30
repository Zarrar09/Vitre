import test from 'node:test';
import assert from 'node:assert/strict';
import { PET_NAMES, Strokes, isHungry, nextMove } from '../src/core/pet.mjs';
import { TRICKS, PetGrowth, dayOf, grow, knows, tricksOf } from '../src/core/pet-growth.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { PETS, FOODS, HEART, DROP, SPARKS } from '../src/ui/pet-sprites.mjs';
import { PERFORMED } from '../src/ui/pet-tricks.mjs';
import { landing } from '../src/ui/pet-body.mjs';
import { POSES, posePosition, rowsOf, sheetSvg } from '../src/ui/pet-sheet.mjs';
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
  for (const [name, { colours, picture }] of Object.entries({ heart: HEART, drop: DROP, ...SPARKS })) drawn.push([name, colours, picture, 8]);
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

test('a gap keeps a pose from showing beside the one before it', () => {
  assert.match(sheetSvg({ a: '#111111' }, ['aa\n..', 'a.\n..'], 1), /viewBox="0 0 6 2".*d="M0 0h2v1h-2zM3 0h1v1h-1z"/);
  // A background of 4.25 poses moves by 3.25 at 100 %, and the next pose is 1.0625 away.
  assert.deepEqual(POSES.map(pose => Math.round(parseFloat(posePosition(pose)) * 3.25 * 100) / 1e4), [0, 1.0625, 2.125, 3.1875]);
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

test('it does a trick now and then, if it knows one', () => {
  assert.equal(nextMove({ at: 0, reach: 5, awake: 0, tricks: true, random: chances(0.95) }).kind, 'trick');
  assert.notEqual(nextMove({ at: 0, reach: 5, awake: 0, random: chances(0.95) }).kind, 'trick');
});

const DAY = 24 * HOUR;

test('a day counts once, and once more when somebody was nice', () => {
  const none = { day: '', cared: false, grown: 0, shown: 0 }, there = grow(none, 'a');
  assert.equal(there.grown, 1);
  assert.equal(grow(there, 'a'), there);
  const cared = grow(there, 'a', true);
  assert.equal(cared.grown, 2);
  assert.equal(grow(cared, 'a', true), cared);
  assert.deepEqual(grow(cared, 'b'), { ...cared, day: 'b', cared: false, grown: 3 });
});

test('a pet learns one trick after the other, each kind for itself, and forgets none', () => {
  const clock = { now: new Date(2026, 5, 1, 12).getTime() }, prefs = new MemoryPrefs(), growth = new PetGrowth({ prefs, now: () => clock.now }), heard = [];
  growth.on(kind => heard.push(kind));
  growth.lives('cat');
  assert.deepEqual([growth.known('cat'), growth.fresh('cat')], [[], null]);
  growth.lives('cat', { cared: true });
  assert.deepEqual([growth.known('cat'), growth.fresh('cat'), growth.known('dog')], [['spin'], 'spin', []]);
  growth.showed('cat');
  assert.equal(growth.fresh('cat'), null);
  assert.deepEqual(heard, ['cat', 'cat']);
  clock.now += 100 * DAY;
  assert.deepEqual(growth.known('cat'), ['spin'], 'after a long absence');
  let days = 1;
  while (growth.known('cat').length < tricksOf('cat').length && days < 99) { growth.lives('cat', { cared: true }); clock.now += DAY; days++; }
  assert.equal(days, 13);
  assert.deepEqual(growth.known('cat'), ['spin', 'catch', 'pounce', 'roll', 'flip']);
  assert.equal(growth.fresh('cat'), 'catch', 'those it has not shown yet come one by one');
  growth.lives('none', { cared: true });
  assert.deepEqual(Object.keys(prefs.get('state.petGrowth')), ['cat']);
});

test('what is written down about it is read with care', () => {
  const growth = value => new PetGrowth({ prefs: new MemoryPrefs({ 'state.petGrowth': value }) });
  for (const value of [null, 3, 'x', { cat: null }, { cat: { grown: 'many', shown: -3 } }, { cat: { grown: 1.5 } }]) assert.deepEqual(growth(value).known('cat'), [], JSON.stringify(value));
  assert.equal(knows(1e9), 5);
  assert.equal(dayOf(new Date(2026, 0, 2, 23, 59).getTime()), '2026-1-2');
});

test('every trick has a name, a pet that learns it, and frames in order', () => {
  assert.deepEqual(Object.keys(PERFORMED).sort(), Object.keys(TRICKS).sort());
  assert.deepEqual([...new Set(Object.keys(PET_NAMES).flatMap(tricksOf))].sort(), Object.keys(TRICKS).sort());
  for (const kind of Object.keys(PET_NAMES)) assert.equal(new Set(tricksOf(kind)).size, 5, kind);
  for (const [name, trick] of Object.entries(PERFORMED)) for (const way of [1, -1]) {
    const { ms, things = [], ...parts } = trick({ way, from: 0, to: trick.far ? way * trick.far : 0, food: FOODS.cat });
    assert.ok(ms >= 500 && ms <= 2500, name);
    for (const [part, frames] of [...Object.entries(parts), ...things.map(thing => ['a thing', thing.frames])]) {
      const at = frames.map(frame => frame.offset).filter(offset => offset !== undefined);
      assert.deepEqual(at, [...at].sort((a, b) => a - b), `${name}: ${part} goes back in time`);
      assert.ok(at.every(offset => offset >= 0 && offset <= 1), `${name}: ${part}`);
    }
    for (const { ms: long, delay = 0 } of things) assert.ok(delay + long <= ms, `${name}: a thing outlasts it`);
    if (parts.walker) assert.deepEqual([parts.walker[0].transform, parts.walker.at(-1).transform], ['translateX(0px)', `translateX(${way * trick.far}px)`], name);
  }
});

test('a trick goes where there is room', () => {
  const at = (at, left, reach, far = 34) => landing({ at, left, reach, far });
  assert.equal(at(0, false, 100), 34);
  assert.equal(at(0, true, 100), -34);
  assert.equal(at(0, false, 20), 20, 'as far as its place goes');
  assert.equal(at(100, false, 100), 66, 'the other way from the edge');
  assert.equal(at(0, false, 4), 0, 'on the spot');
  assert.equal(at(10, false, 100, 0), 10);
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
