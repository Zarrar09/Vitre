import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteLabel } from '../src/core/address.mjs';

test('the address pill shows the site, with a lock for https', () => {
  assert.deepEqual(siteLabel('https://www.example.com/a/b?c=1'), { text: 'example.com', icon: 'lock', secure: true });
  assert.deepEqual(siteLabel('http://intranet:8080/x'), { text: 'intranet:8080', icon: 'globe', secure: false });
});

test('start pages invite a search, and other pages show their own name', () => {
  for (const url of ['', null, 'about:newtab', 'about:home', 'about:blank']) assert.equal(siteLabel(url).icon, 'search');
  assert.equal(siteLabel('about:preferences#privacy').text, 'about:preferences');
  assert.deepEqual(siteLabel('file:///C:/Users/z/notes%20one.html'), { text: 'notes one.html', icon: 'folder', secure: false });
  assert.equal(siteLabel('not a url').text, 'not a url');
});

test('home is a new tab, the home page or a blank tab, not a private window page', async () => {
  const { isHomePage } = await import('../src/core/address.mjs');
  for (const url of ['', null, 'about:newtab', 'about:home', 'about:blank', 'chrome://browser/content/blanktab.html']) assert.equal(isHomePage(url), true, String(url));
  for (const url of ['about:privatebrowsing', 'about:preferences', 'https://example.com/']) assert.equal(isHomePage(url), false, url);
});
