// Exercises the Firefox host against a small fake of gBrowser and Services.prefs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FirefoxTabs, FirefoxPrefs } from '../src/hosts/firefox/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';

class FakeTab extends EventTarget {
  constructor(url) {
    super();
    this.attrs = new Map();
    this.label = url; this.image = ''; this.pinned = false; this.selected = false;
    this.closing = false; this.hidden = false; this.isConnected = true; this.soundPlaying = false;
    this.lastAccessed = 1;
    this.linkedBrowser = { currentURI: { spec: url }, hasBeforeUnload: false };
  }
  hasAttribute(n) { return this.attrs.has(n); }
}

function fakeGBrowser() {
  const container = new EventTarget();
  const fire = (type, tab) => { const e = new Event(type); Object.defineProperty(e, 'target', { value: tab }); container.dispatchEvent(e); };
  const g = {
    tabs: [], tabContainer: container, progress: null,
    get selectedTab() { return this.tabs.find(t => t.selected); },
    set selectedTab(tab) { for (const t of this.tabs) t.selected = t === tab; fire('TabSelect', tab); },
    addTabsProgressListener(l) { this.progress = l; },
    removeTabsProgressListener() { this.progress = null; },
    getTabForBrowser(b) { return this.tabs.find(t => t.linkedBrowser === b); },
    addTrustedTab(url, { index } = {}) {
      const tab = new FakeTab(url);
      this.tabs.splice(index ?? this.tabs.length, 0, tab);
      fire('TabOpen', tab);
      return tab;
    },
    removeTab(tab) { tab.closing = true; fire('TabClose', tab); this.tabs.splice(this.tabs.indexOf(tab), 1); tab.isConnected = false; },
    moveTabTo(tab, { tabIndex }) { this.tabs.splice(this.tabs.indexOf(tab), 1); this.tabs.splice(tabIndex, 0, tab); fire('TabMove', tab); },
    pinTab(tab) { tab.pinned = true; fire('TabPinned', tab); },
    unpinTab(tab) { tab.pinned = false; fire('TabUnpinned', tab); },
    discardBrowser(tab) { tab.attrs.set('pending', ''); fire('TabBrowserDiscarded', tab); },
  };
  return g;
}

test('tabs map onto gBrowser and emit host events', () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const model = new TabModel(tabs);
  const a = tabs.open({ url: 'https://a.example/' });
  const b = tabs.open({ url: 'https://b.example/', background: true });
  assert.equal(model.size, 2);
  assert.equal(model.active().id, a);
  tabs.activate(b);
  assert.equal(model.active().id, b);
  tabs.discard(a);
  assert.equal(model.get(a).discarded, true);
  tabs.discard(b);
  assert.equal(model.get(b).discarded, false, 'selected tab is never discarded');
  tabs.move(b, 0);
  assert.deepEqual(model.list().map(t => t.id), [b, a]);
  tabs.pin(a, true);
  assert.equal(model.get(a).pinned, true);
  const browser = gBrowser.tabs.find(t => t.label === 'https://a.example/').linkedBrowser;
  browser.currentURI = { spec: 'https://a.example/next' };
  gBrowser.progress.onLocationChange(browser);
  assert.equal(model.get(a).url, 'https://a.example/next');
  tabs.close(a);
  assert.equal(model.size, 1);
  assert.equal(tabs.get(a), null);
  tabs.dispose();
});

test('prefs store JSON under vitre.* and notify', () => {
  const store = new Map();
  let observer = null;
  const Services = { prefs: {
    PREF_STRING: 32, PREF_INVALID: 0,
    getPrefType: n => (store.has(n) ? 32 : 0),
    getStringPref: n => store.get(n),
    setStringPref: (n, v) => { store.set(n, v); observer?.observe(null, 'nsPref:changed', n); },
    clearUserPref: n => { store.delete(n); observer?.observe(null, 'nsPref:changed', n); },
    addObserver: (_p, o) => { observer = o; },
    removeObserver: () => { observer = null; },
  } };
  const p = new FirefoxPrefs(Services);
  const seen = [];
  p.on('launcher.radius', v => seen.push(v));
  p.set('launcher.radius', 180);
  assert.equal(store.get('vitre.launcher.radius'), '180');
  assert.equal(p.get('launcher.radius'), 180);
  p.set('launcher.radius', undefined);
  assert.equal(p.get('launcher.radius', 'dflt'), 'dflt');
  assert.deepEqual(seen, [180, undefined]);
  p.dispose();
});
