import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KeyTries } from '../src/core/key-tries.mjs';

test('keys count together, and one after the other', () => {
  const tries = new KeyTries([['Alt', 'S']]);
  assert.equal(tries.press(['Alt'], 0), false);
  assert.equal(tries.press(['Alt', 'S'], 50), true);
  assert.equal(tries.press(['Alt'], 1000), false);
  assert.equal(tries.press(['S'], 3000), true, 'Alt was let go two seconds ago');
  assert.equal(tries.press(['S'], 3100), false, 'and begins anew after that');
});

test('a key from long ago does not count, unless it is kept for longer', () => {
  const tries = new KeyTries([['Alt', 'S']]);
  tries.press(['Alt'], 0);
  assert.equal(tries.press(['S'], 5000), false);
  assert.deepEqual(tries.missing(5000), ['Alt']);
  tries.press(['Alt'], 10000, 8000);
  assert.equal(tries.press(['S'], 15000), true);
});

test('any round will do, and the nearest one says what it needs', () => {
  const tries = new KeyTries([['Alt', 'Right'], ['Alt', 'Left']]);
  assert.deepEqual(tries.missing(0), []);
  tries.press(['Left'], 0);
  assert.deepEqual(tries.missing(10), ['Alt']);
  assert.equal(tries.press(['Alt'], 20), true);
  assert.equal(new KeyTries([['Enter']]).press(['Enter'], 0), true);
});
