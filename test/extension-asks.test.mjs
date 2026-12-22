import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../src/core/emitter.mjs';
import { askWords } from '../src/core/extension-asks.mjs';
import { askEntries } from '../src/ui/extension-asks.mjs';

const UPDATE = { id: 'update:a@test', kind: 'update', name: 'Night Reader', icon: '' };
const ADDED = { id: 'added:b@test', kind: 'added', name: 'Tab Tree', icon: '' };
const IMPORTED = { id: 'imported', kind: 'imported', count: 3 };

test('each kind of what an extension waits for has its words', () => {
  assert.equal(askWords(UPDATE).news, 'Night Reader wants a new permission');
  assert.equal(askWords(ADDED).news, 'Another program has added Tab Tree');
  assert.equal(askWords(IMPORTED).news, '3 extensions are ready to be added');
  assert.equal(askWords({ ...IMPORTED, count: 1 }).news, '1 extension is ready to be added');
  for (const ask of [UPDATE, ADDED, IMPORTED]) {
    const { name, line, button } = askWords(ask);
    assert.ok(name && line && button, ask.kind);
  }
});

test('an entry of the menu answers what it says', () => {
  const answered = [];
  const asks = Object.assign(new Emitter('change'), { list: [IMPORTED, UPDATE], answer: id => answered.push(id) });
  const entries = askEntries(asks);
  assert.deepEqual(entries.map(e => e.label), ['3 extensions are ready to be added', 'Night Reader wants a new permission']);
  entries[1].run();
  assert.deepEqual(answered, ['update:a@test']);
});
