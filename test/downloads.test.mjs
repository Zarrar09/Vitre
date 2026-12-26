import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileIcon, sizeText, agoText, downloadLine } from '../src/core/downloads.mjs';
import { clockFace } from '../src/core/notch-tools.mjs';

test('a file is known by its name', () => {
  assert.equal(fileIcon('Cat.JPG'), 'photo');
  assert.equal(fileIcon('setup.exe'), 'app');
  assert.equal(fileIcon('report.pdf'), 'document');
  assert.equal(fileIcon('no ending'), 'document');
});

test('sizes and times read the way people say them', () => {
  assert.deepEqual([0, 900, 1536, 25e6, 3e9, undefined].map(sizeText), ['0 bytes', '900 bytes', '1.5 KB', '24 MB', '2.8 GB', '']);
  const now = new Date(2026, 11, 22, 10, 0).getTime(), h = 3600000;
  assert.equal(agoText(now - 20000, now), 'just now');
  assert.equal(agoText(now - 5 * 60000, now), '5 min ago');
  assert.equal(agoText(now - 3 * h, now), '3 h ago');
  assert.equal(agoText(now - 12 * h, now), 'yesterday');
  assert.equal(agoText(now - 50 * h, now), '2 days ago');
});

test('the line under a file says what matters in its state', () => {
  const d = { url: 'https://www.example.com/a.zip', time: 1000, size: 2048, loaded: 512, total: 2048 };
  assert.equal(downloadLine({ ...d, state: 'running' }, 2000), '512 bytes of 2 KB · example.com');
  assert.equal(downloadLine({ ...d, state: 'done' }, 2000), '2 KB · example.com · just now');
  assert.equal(downloadLine({ ...d, state: 'missing' }, 2000), 'Moved or deleted · example.com · just now');
});

test('the clock has two digits over two, and its hands at that time', () => {
  const face = clockFace(new Date(2026, 0, 1, 9, 5).getTime());
  assert.deepEqual(face, { hour: '09', minute: '05', turns: { hour: 272.5, minute: 30 } });
});
