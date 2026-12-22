import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessOfSearch } from '../src/hosts/firefox/search-less.mjs';

const left = (...params) => lessOfSearch({ base: 'https://a.example/', params }).params.map(p => p.name);

test('a search goes without the code of a partner, an experiment or a company', () => {
  assert.deepEqual(left({ name: 'client', value: '{partnerCode}' }, { name: 'channel', experimentConfig: 'google_channel_row' }, { name: 'channel', enterpriseValue: 'entpr' }), []);
  assert.deepEqual(left({ name: 'pc', value: '{partnerCode}' }, { name: 'form', value: 'MOZLBR' }), []);
});

test('nor with a campaign, or the name of the program under any name', () => {
  assert.deepEqual(left({ name: 'mkevt', value: '1' }, { name: 'utm_source', value: 'firefox-search' }, { name: 'sourceid', value: 'Mozilla-search' }, { name: 'frm', value: 'ff' }, { name: 'src', value: 'moz' }), []);
});

test('what the answer depends on stays', () => {
  assert.deepEqual(left({ name: 'client', value: 'firefox' }, { name: 'channel', value: 'fen' }), ['client'], 'suggestions as a list');
  assert.deepEqual(left({ name: 'sId', value: '77' }, { name: 'fmt', value: 'osr' }, { name: 'ie', value: 'utf-8' }, { name: 'locale', value: '{language}' }), ['sId', 'fmt', 'ie', 'locale']);
});

test('a value that is missing is no code, whichever way it is missing', () => {
  assert.deepEqual(left({ name: 'ie', value: 'utf-8', experimentConfig: null, enterpriseValue: null }, { name: 'noQueryURLs', value: null }), ['ie', 'noQueryURLs']);
});

test('the rest of the address is as it was, and it is not changed in place', () => {
  const url = { base: 'https://a.example/', method: 'GET', searchTermParamName: 'q', params: [{ name: 'form', value: 'X' }] };
  assert.deepEqual(lessOfSearch(url), { base: 'https://a.example/', method: 'GET', searchTermParamName: 'q', params: [] });
  assert.equal(url.params.length, 1);
  const plain = { base: 'https://a.example/' };
  assert.equal(lessOfSearch(plain), plain);
});
