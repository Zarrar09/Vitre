import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyScore, rankTabs } from '../src/core/fuzzy.mjs';

test('characters must appear in order', () => {
  assert.ok(fuzzyScore('gml', 'Gmail inbox'));
  assert.equal(fuzzyScore('lmg', 'Gmail'), null);
});

test('substring beats scattered, word start beats middle', () => {
  assert.ok(fuzzyScore('docs', 'Northwind Docs').score > fuzzyScore('docs', 'dark ocean sky').score);
  assert.ok(fuzzyScore('map', 'Trail Maps').score > fuzzyScore('map', 'Bitmap editor').score);
});

test('indices point at matched characters', () => {
  assert.deepEqual(fuzzyScore('cod', 'Code Harbor').indices, [0, 1, 2]);
  assert.deepEqual(fuzzyScore('ch', 'Code Harbor').indices, [0, 5]);
});

test('rankTabs uses title and host, keeps mru order on ties', () => {
  const tabs = [
    { id: 1, title: 'Inbox', url: 'https://mail.example/' },
    { id: 2, title: 'Mailing list', url: 'https://lists.example/' },
    { id: 3, title: 'Weather', url: 'https://weather.example/' },
  ];
  const r = rankTabs('mail', tabs).map(x => x.tab.id);
  assert.deepEqual(r, [2, 1]);
  assert.deepEqual(rankTabs('', tabs).map(x => x.tab.id), [1, 2, 3]);
  assert.deepEqual(rankTabs('zzz', tabs), []);
});
