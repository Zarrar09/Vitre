import { test } from 'node:test';
import assert from 'node:assert/strict';
import { letterIcon } from '../src/ui/dom.mjs';

const decode = src => decodeURIComponent(src.slice('data:image/svg+xml,'.length));

test('letter icons use the host, are stable, and escape markup', () => {
  const a = letterIcon({ url: 'https://www.example.com/x', title: 'Whatever' });
  assert.match(decode(a), />E<\/text>/);
  assert.equal(letterIcon({ url: 'https://example.com/other', title: 'Other' }), a, 'same host, same icon');
  assert.match(decode(letterIcon({ url: 'about:newtab', title: 'New Tab' })), />N<\/text>/);
  assert.match(decode(letterIcon({ url: 'about:blank', title: '&&' })), />\?<\/text>/);
  assert.match(decode(letterIcon({ url: 'https://école.fr/', title: 'École' })), />É<\/text>/);
});
