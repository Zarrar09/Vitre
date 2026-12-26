import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FoundWords } from '../src/hosts/firefox/found-words.mjs';
import { contrast, rgbOf } from '../src/core/colour.mjs';

function setup(accent) {
  const prefs = {}, heard = new Set();
  const win = { Services: { prefs: { getDefaultBranch: () => ({ setStringPref: (name, value) => { prefs[name] = value; } }) } } };
  const settings = { get: () => accent, on: (key, fn) => { heard.add(fn); return () => heard.delete(fn); } };
  const words = new FoundWords({ win, settings });
  return { prefs, words, heard, set: value => { for (const fn of heard) fn(value); } };
}

const GROUND = 'ui.textHighlightBackground', INK = 'ui.textHighlightForeground';
const numbers = colour => colour.match(/\d+/g).map(Number);

test('the word that is gone to takes the accent, with text that reads on it (issue #306)', () => {
  const t = setup('#5e5ce6');
  assert.equal(t.prefs['ui.textSelectAttentionBackground'], '#5e5ce6');
  assert.equal(t.prefs['ui.textSelectAttentionForeground'], '#fff');
  t.set('#ffd60a');
  assert.equal(t.prefs['ui.textSelectAttentionBackground'], '#ffd60a');
  assert.equal(t.prefs['ui.textSelectAttentionForeground'], '#000');
  t.words.dispose();
  assert.equal(t.heard.size, 0);
});

// Firefox swaps the two colours of a mark whose brightness is within this of the page's
// (nsTextPaintStyle::EnsureSufficientContrast).
const TOO_CLOSE = 25000;
const brightness = ([red, green, blue]) => 299 * red + 587 * green + 114 * blue;

test('the others read, and stand out from a white and a pale page, with any accent', () => {
  const t = setup('');
  for (const accent of ['', '#5e5ce6', '#ffd60a', '#30d158', '#ff375f', '#64d2ff', '#ffffff', '#000000']) {
    t.set(accent);
    assert.ok(Object.values(t.prefs).every(Boolean), `no colour is left empty with "${accent}"`);
    const ground = numbers(t.prefs[GROUND]);
    assert.ok(contrast(ground, rgbOf(t.prefs[INK])) > 4.5, `text on ${ground}`);
    for (const page of [[255, 255, 255], [232, 238, 247], [22, 24, 29]]) assert.ok(Math.abs(brightness(ground) - brightness(page)) > TOO_CLOSE, `${ground} on ${page}`);
  }
});
