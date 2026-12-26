import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileKind, sizeText, agoText, downloadLine, leftText, transferLine, transfersTogether } from '../src/core/downloads.mjs';
import { clockFace } from '../src/core/notch-tools.mjs';

test('a file is known by its name', () => {
  assert.equal(fileKind('Cat.JPG'), 'photo');
  assert.equal(fileKind('setup.exe'), 'app');
  assert.equal(fileKind('report.pdf'), 'document');
  assert.equal(fileKind('no ending'), 'document');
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

test('how long a file still takes is said no more exactly than anybody can know (issue #363)', () => {
  assert.deepEqual([2, 12, 58, 61, 119, 600, 3599, 3700, 5000, 90000, NaN, Infinity].map(leftText),
    ['almost there', '15 s left', '1 min left', '1 min left', '2 min left', '10 min left', '1 h left', '1 h left', '1 h 20 min left', '25 h left', '', '']);
});

test('a file on its way says how fast it is, and what it waits for when nothing comes', () => {
  const MB = 1024 * 1024, d = { state: 'running', url: 'https://www.example.com/a.zip', loaded: 100 * MB, total: 400 * MB, speed: 10 * MB, movedAt: 1000 };
  assert.equal(transferLine(d, 2000), '10 MB/s \u00b7 30 s left \u00b7 100 MB of 400 MB \u00b7 example.com');
  assert.equal(transferLine(d, 2000, { short: true }), '10 MB/s \u00b7 30 s left');
  assert.equal(transferLine({ ...d, total: 0 }, 2000), '10 MB/s \u00b7 100 MB \u00b7 example.com');
  assert.equal(transferLine(d, 9000), 'Waiting for example.com \u00b7 100 MB of 400 MB');
  assert.equal(transferLine({ ...d, state: 'paused' }, 9000), 'Paused \u00b7 100 MB of 400 MB \u00b7 example.com');
  assert.equal(transferLine({ ...d, loaded: 0, total: 0, speed: 0 }, 2000), 'Starting \u00b7 example.com');
  assert.equal(transfersTogether([d, { ...d, state: 'paused' }], 2000), null, 'one alone says it itself');
  assert.equal(transfersTogether([d, d], 2000).line, '20 MB/s \u00b7 30 s left');
  assert.equal(transfersTogether([d, { ...d, total: 0 }], 2000).line, '20 MB/s');
  assert.equal(downloadLine({ ...d, state: 'failed', why: 'source' }), 'The connection broke off \u00b7 example.com');
});
