import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../src/core/emitter.mjs';

test('listeners hear their event until they are taken off', () => {
  const source = new Emitter('change', 'list'), heard = [];
  const off = source.on('change', detail => heard.push(detail));
  source.emit('change', 1);
  source.emit('list', 2);
  off();
  source.emit('change', 3);
  assert.deepEqual(heard, [1]);
});

test('an event a source does not have is an error, for who listens and who tells', () => {
  const source = new Emitter('change', 'list');
  assert.throws(() => source.on('chnage', () => {}), /no event chnage, only change, list/);
  assert.throws(() => source.emit('lists'), /no event lists/);
  assert.doesNotThrow(() => new Emitter().on('sidebar.width', () => {}), 'one with no names takes any');
});

test('a listener may take itself off, or add another, as it is told', () => {
  const source = new Emitter('change'), heard = [];
  const off = source.on('change', () => { heard.push('once'); off(); source.on('change', () => heard.push('later')); });
  source.emit('change');
  source.emit('change');
  assert.deepEqual(heard, ['once', 'later']);
});
