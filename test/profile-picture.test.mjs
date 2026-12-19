import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPictures, pictureKind } from '../src/core/profile-picture.mjs';
import { Settings } from '../src/core/settings.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { exportTheme } from '../src/core/themes.mjs';
import { createMockHost } from '../src/core/host.mjs';

const values = text => findPictures(text).map(p => p.value);

test('every choice is one emoji, there once, in full rows of seven', () => {
  const all = findPictures();
  for (const { value, name } of all) assert.equal(pictureKind(value), 'emoji', name);
  assert.equal(new Set(all.map(p => p.value)).size, all.length);
  assert.equal(all.length % 7, 0);
});

test('typing finds an emoji by the start of any of its words', () => {
  assert.deepEqual(values('pengu'), ['🐧']);
  assert.ok(values('HEART').length >= 4);
  assert.deepEqual(values('blue heart'), ['💙']);
  assert.deepEqual(values('nothing like it'), []);
});

test('one or two letters are initials first, any emoji can be pasted', () => {
  assert.equal(values('z')[0], 'Z');
  assert.equal(values('zm')[0], 'ZM');
  assert.ok(values('ca').includes('🐱'), 'and still find emoji');
  assert.deepEqual(values('🦩'), ['🦩'], 'one that is not on offer');
  assert.deepEqual(values('👩🏽‍🚀'), ['👩🏽‍🚀'], 'made of several characters');
  assert.equal(values('❤')[0], '❤️', 'drawn in colour');
  assert.deepEqual(findPictures('🦊').map(p => p.name), ['Fox']);
});

test('the setting takes a picture and nothing else, and a shared theme leaves it out', () => {
  const settings = new Settings(createMockHost({ platform: 'win' }).prefs, SCHEMA);
  for (const ok of ['🦊', 'ZM', 'picture-12.webp', '👩🏽‍🚀', '']) {
    settings.set('profile.picture', ok);
    assert.equal(settings.get('profile.picture'), ok);
  }
  settings.set('profile.picture', '🐸');
  for (const bad of ['../picture-1.webp', 'https://example.com/a.png', 'Zed', '🦊🦊', '<b>']) {
    try { settings.set('profile.picture', bad); } catch { /* refused */ }
    assert.equal(settings.get('profile.picture'), '🐸', bad);
  }
  assert.ok(!JSON.stringify(exportTheme(settings)).includes('🐸'));
  assert.deepEqual(['', '🐸', 'Z', 'picture-1.webp', 'what'].map(pictureKind), ['none', 'emoji', 'initials', 'photo', 'none']);
});
