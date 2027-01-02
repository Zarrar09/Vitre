import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crashNote, wordsOf } from '../src/core/crash-note.mjs';

test('a note says what stands beside the button, and nothing else', () => {
  const note = crashNote({ version: '1.09', system: 'Windows 11 (26100)', graphics: 'NVIDIA GeForce RTX 3060', tabs: 14, again: true, url: 'https://a.example/' });
  assert.deepEqual(note, { version: '1.09', system: 'Windows 11 (26100)', graphics: 'NVIDIA GeForce RTX 3060', tabs: 14, again: true });
  assert.equal(wordsOf(note), 'Vitre 1.09, Windows 11 (26100), NVIDIA GeForce RTX 3060, 14 tabs, twice in a row');
});

test('what the computer does not say is left out', () => {
  const note = crashNote({ version: '1.10', system: 'Fedora Linux 44, GNOME', graphics: undefined, tabs: 1 });
  assert.equal(wordsOf(note), 'Vitre 1.10, Fedora Linux 44, GNOME, 1 tab');
  assert.equal(note.graphics, '');
  assert.equal(crashNote({ version: '1.10', system: 'x'.repeat(500), tabs: NaN }).system.length, 80);
});
