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

test('found words take the accent, with text that reads on it (issue #306)', () => {
  const t = setup('#5e5ce6');
  assert.equal(t.prefs['ui.textSelectAttentionBackground'], '#5e5ce6');
  assert.equal(t.prefs['ui.textSelectAttentionForeground'], '#fff');
  assert.ok(contrast(rgbOf(t.prefs['ui.textHighlightBackground']), rgbOf(t.prefs['ui.textHighlightForeground'])) > 7);
  t.set('#ffd60a');
  assert.equal(t.prefs['ui.textSelectAttentionBackground'], '#ffd60a');
  assert.equal(t.prefs['ui.textSelectAttentionForeground'], '#000');
});

test('without an accent they stay as Firefox has them', () => {
  const none = setup('none');
  assert.deepEqual(none.prefs, {});
  const t = setup('#5e5ce6');
  t.set('none');
  assert.ok(Object.values(t.prefs).every(value => value === ''));
  t.words.dispose();
  assert.equal(t.heard.size, 0);
});
