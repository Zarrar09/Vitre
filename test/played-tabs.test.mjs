import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayedTabs } from '../src/core/played-tabs.mjs';

const tab = (id, props = {}) => ({ id, url: `https://${id}.test/`, audible: false, muted: false, ...props });
const loud = (id, props) => tab(id, { audible: true, ...props });
const SECOND = 1000;

test('a tab that is silent again leaves the notch, and so does a muted one (issue #297)', () => {
  const played = new PlayedTabs();
  assert.deepEqual(played.among([loud('a'), loud('b'), tab('c')], { now: 0 }), ['a', 'b']);
  assert.deepEqual(played.among([tab('a'), loud('b')], { now: 1 }), ['b']);
  assert.deepEqual(played.among([tab('a'), loud('b', { muted: true })], { now: 2 }), []);
});

test('one that was paused in the notch can be played again there for a moment (issue #329)', () => {
  const played = new PlayedTabs();
  played.among([loud('a')], { now: 0 });
  played.told('a', 'pause', 0);
  assert.deepEqual(played.among([loud('a')], { now: 1000 }), ['a'], 'Firefox is a little late to say that it is silent');
  assert.deepEqual(played.among([tab('a')], { now: 19 * SECOND }), ['a']);
  assert.deepEqual(played.among([tab('a')], { now: 20 * SECOND }), []);
});

test('once it played again, its next silence is an end like any other', () => {
  for (const again of [p => p.told('a', 'play', 1), p => { p.among([tab('a')], { now: 1 }); p.among([loud('a')], { now: 2 }); }]) {
    const played = new PlayedTabs();
    played.among([loud('a')], { now: 0 });
    played.told('a', 'pause', 0);
    again(played);
    assert.deepEqual(played.among([tab('a')], { now: 3 }), []);
  }
});

test('nothing goes from under the pointer, but a tab that shows another page or was closed', () => {
  const played = new PlayedTabs();
  played.among([loud('a'), loud('b'), loud('c')], { now: 0 });
  assert.deepEqual(played.among([tab('a'), tab('b', { url: 'https://other.test/' })], { now: 1, held: true }), ['a']);
  assert.deepEqual(played.among([tab('a')], { now: 2 }), []);
});
