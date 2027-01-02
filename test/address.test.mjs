import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brief, siteName, siteLabel, siteOf, shortAddress } from '../src/core/address.mjs';

test('the address pill shows the site, with a lock for https', () => {
  assert.deepEqual(siteLabel('https://www.example.com/a/b?c=1'), { text: 'example.com', icon: 'lock', secure: true });
  assert.deepEqual(siteLabel('http://intranet:8080/x'), { text: 'intranet:8080', icon: 'globe', secure: false });
});

test('start pages invite a search, and other pages show their own name', () => {
  for (const url of ['', null, 'about:newtab', 'about:home', 'about:blank']) assert.equal(siteLabel(url).icon, 'search');
  assert.equal(siteLabel('about:preferences#privacy').text, 'Browser settings');
  assert.equal(siteLabel('about:mozilla').text, 'about:mozilla');
  assert.deepEqual(siteLabel('file:///C:/Users/z/notes%20one.html'), { text: 'notes one.html', icon: 'folder', secure: false });
  assert.equal(siteLabel('not a url').text, 'not a url');
});

test('home is a new tab, the home page or a blank tab, not a private window page', async () => {
  const { isHomePage } = await import('../src/core/address.mjs');
  for (const url of ['', null, 'about:newtab', 'about:home', 'about:blank', 'about:privatebrowsing', 'chrome://browser/content/blanktab.html']) assert.equal(isHomePage(url), true, String(url));
  for (const url of ['about:preferences', 'https://example.com/']) assert.equal(isHomePage(url), false, url);
});

test('the short address is the site and path, and home has none of its own', () => {
  assert.equal(shortAddress('https://www.example.com/'), 'example.com');
  assert.equal(shortAddress('https://en.wikipedia.org/wiki/Cat?x=1#top'), 'en.wikipedia.org/wiki/Cat');
  assert.equal(shortAddress('chrome://browser/content/blanktab.html'), 'Start page');
  assert.equal(shortAddress('chrome://browser/content/vitre/ui/pages/day.html'), 'Vitre');
  assert.equal(shortAddress(''), 'Start page');
  assert.equal(shortAddress('about:config'), 'Vitre');
  assert.equal(shortAddress('not an address'), 'not an address');
});

test('nobody reads millions of letters, so nothing shows them', () => {
  const picture = `data:image/png;base64,${'A'.repeat(3e6)}`, long = `https://www.example.com/${'a'.repeat(9000)}`;
  for (const shown of [brief(picture), shortAddress(picture), shortAddress(long), siteLabel(picture).text]) assert.ok(shown.length < 500, `${shown.length}`);
  assert.equal(siteLabel(long).text, 'example.com');
  assert.ok(brief(picture).startsWith('data:image/png') && brief(picture).endsWith('\u2026'));
  assert.equal(brief('Short'), 'Short');
  assert.equal(brief(undefined), undefined);
});

test('a site goes by its own word, whatever is in front of it or behind', () => {
  const names = {
    'en.wikipedia.org': 'wikipedia', 'bbc.co.uk': 'bbc', 'mail.google.com': 'google', 'example.com': 'example',
    'news.yahoo.co.jp': 'yahoo', 't.co': 't', 'x.com': 'x', localhost: 'localhost', '127.0.0.1': '127.0.0.1', '[::1]': '[::1]', '': '',
  };
  for (const [host, name] of Object.entries(names)) assert.equal(siteName(host), name, host);
});

test('only web addresses have a site', () => {
  assert.equal(siteOf('https://www.example.com/a'), 'example.com');
  assert.equal(siteOf('HTTP://intranet:8080/'), 'intranet');
  for (const url of ['chrome://browser/content/blanktab.html', 'moz-extension://3b2c/page.html', 'about:blank', 'data:text/html,x', '', null, undefined]) assert.equal(siteOf(url), '', String(url));
});
