import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockHost, MemoryPrefs, detectPlatform } from '../src/core/host.mjs';

function host() {
  let t = 1000;
  return { h: createMockHost({ now: () => (t += 10), platform: 'linux' }) };
}

test('opening tabs activates the newest unless background', () => {
  const { h } = host();
  const a = h.tabs.open({ url: 'https://a.example/' });
  const b = h.tabs.open({ url: 'https://b.example/', background: true });
  assert.equal(h.tabs.get(a).active, true);
  assert.equal(h.tabs.get(b).active, false);
  const c = h.tabs.open({ url: 'https://c.example/' });
  assert.equal(h.tabs.get(c).active, true);
  assert.equal(h.tabs.list().filter(t => t.active).length, 1);
});

test('pinned tabs stay ahead of normal tabs', () => {
  const { h } = host();
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b' });
  h.tabs.pin(b, true);
  assert.deepEqual(h.tabs.list().map(t => t.id), [b, a]);
  h.tabs.move(a, 0);
  assert.deepEqual(h.tabs.list().map(t => t.id), [b, a], 'normal tab cannot move above pinned');
  h.tabs.pin(b, false);
  assert.equal(h.tabs.list()[0].pinned, false);
});

test('closing the active tab activates the most recently used one', () => {
  const { h } = host();
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b' });
  const c = h.tabs.open({ url: 'c' });
  h.tabs.activate(a);
  h.tabs.activate(c);
  h.tabs.close(c);
  assert.equal(h.tabs.get(a).active, true);
  assert.equal(h.tabs.get(b).active, false);
});

test('discard skips the active tab and activation reloads', () => {
  const { h } = host();
  const a = h.tabs.open({ url: 'a' });
  const b = h.tabs.open({ url: 'b' });
  h.tabs.discard(b);
  assert.equal(h.tabs.get(b).discarded, false);
  h.tabs.discard(a);
  assert.equal(h.tabs.get(a).discarded, true);
  h.tabs.activate(a);
  assert.equal(h.tabs.get(a).discarded, false);
});

test('events fire for each change', () => {
  const { h } = host();
  const seen = [];
  for (const type of ['open', 'close', 'activate', 'move', 'update']) h.tabs.on(type, () => seen.push(type));
  const a = h.tabs.open({ url: 'a' });
  h.tabs.open({ url: 'b', background: true });
  h.tabs.move(a, 1);
  h.tabs.close(a);
  assert.deepEqual(seen.filter(s => s !== 'update'), ['open', 'activate', 'open', 'move', 'close', 'activate']);
});

test('MemoryPrefs persists to storage and notifies', () => {
  const store = new Map();
  const storage = {
    get length() { return store.size; },
    key: i => [...store.keys()][i],
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: k => store.delete(k),
  };
  const p = new MemoryPrefs(storage);
  let got;
  p.on('sidebar.width', v => (got = v));
  p.set('sidebar.width', 280);
  assert.equal(got, 280);
  assert.equal(new MemoryPrefs(storage).get('sidebar.width'), 280);
  p.set('sidebar.width', undefined);
  assert.equal(new MemoryPrefs(storage).get('sidebar.width', 1), 1);
});

test('detectPlatform', () => {
  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)'), 'mac');
  assert.equal(detectPlatform('Mozilla/5.0 (Windows NT 10.0)'), 'win');
  assert.equal(detectPlatform('Mozilla/5.0 (X11; Linux x86_64)'), 'linux');
});

test('mock navigation keeps a history per tab', () => {
  const host = createMockHost();
  const a = host.tabs.open({ url: 'https://a.example/' });
  let changes = 0;
  host.nav.on('change', () => changes++);
  assert.deepEqual(host.nav.state(), { canGoBack: false, canGoForward: false });
  host.nav.visit('https://a.example/next');
  assert.equal(host.tabs.get(a).url, 'https://a.example/next');
  assert.deepEqual(host.nav.state(), { canGoBack: true, canGoForward: false });
  host.nav.back();
  assert.equal(host.tabs.get(a).url, 'https://a.example/');
  assert.deepEqual(host.nav.state(), { canGoBack: false, canGoForward: true });
  host.nav.forward();
  host.nav.forward();
  assert.equal(host.tabs.get(a).url, 'https://a.example/next', 'forward past the end does nothing');
  const b = host.tabs.open({ url: 'https://b.example/' });
  host.tabs.activate(b);
  assert.deepEqual(host.nav.state(), { canGoBack: false, canGoForward: false }, 'each tab has its own history');
  host.nav.home();
  assert.equal(host.tabs.get(b).url, 'about:home');
  assert.ok(changes >= 4);
});
