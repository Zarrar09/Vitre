// Firefox host: the host contract (src/core/host.mjs) on top of gBrowser and Services.prefs.
// Runs inside a browser window (chrome://browser/content/browser.xhtml).

import { Emitter } from '../../core/emitter.mjs';
import { requestPointer } from './pointer.mjs';

const TAB_EVENTS = {
  TabOpen: 'open',
  TabClose: 'close',
  TabSelect: 'activate',
  TabMove: 'move',
  TabPinned: 'update',
  TabUnpinned: 'update',
  TabAttrModified: 'update',
  TabBrowserDiscarded: 'update',
  TabBrowserInserted: 'update',
};

export class FirefoxTabs {
  #win; #gBrowser;
  #ids = new WeakMap();
  #byId = new Map();
  #seq = 0;
  #events = new Emitter();
  #listeners = [];

  constructor(win) {
    this.#win = win;
    this.#gBrowser = win.gBrowser;
    const container = this.#gBrowser.tabContainer;
    for (const [type, mapped] of Object.entries(TAB_EVENTS)) {
      const fn = e => this.#emit(mapped, e.target);
      container.addEventListener(type, fn);
      this.#listeners.push(() => container.removeEventListener(type, fn));
    }
    // URL changes do not fire a tab event; a tabs progress listener catches them.
    const progress = {
      onLocationChange: browser => {
        const tab = this.#gBrowser.getTabForBrowser(browser);
        if (tab) this.#emit('update', tab);
      },
    };
    this.#gBrowser.addTabsProgressListener(progress);
    this.#listeners.push(() => this.#gBrowser.removeTabsProgressListener(progress));
  }

  #id(tab) {
    let id = this.#ids.get(tab);
    if (!id) {
      id = `f${++this.#seq}`;
      this.#ids.set(tab, id);
      this.#byId.set(id, new WeakRef(tab));
    }
    return id;
  }

  #tab(id) {
    const tab = this.#byId.get(id)?.deref();
    return tab && !tab.closing && tab.isConnected ? tab : null;
  }

  #info(tab) {
    const browser = tab.linkedBrowser;
    return {
      id: this.#id(tab),
      url: browser?.currentURI?.spec ?? '',
      title: tab.label,
      icon: tab.image || '',
      pinned: tab.pinned,
      active: tab.selected,
      discarded: tab.hasAttribute('pending') || tab.hasAttribute('discarded'),
      audible: !!tab.soundPlaying,
      sharing: tab.hasAttribute('sharing'),
      hasFormInput: !!browser?.hasBeforeUnload,
      lastAccessed: tab.selected ? Date.now() : tab.lastAccessed,
    };
  }

  #emit(type, tab) {
    if (type === 'close') this.#byId.delete(this.#ids.get(tab));
    this.#events.emit(type, tab ? this.#info(tab) : null);
  }

  list() {
    return [...this.#gBrowser.tabs].filter(t => !t.closing && !t.hidden).map(t => this.#info(t));
  }

  get(id) {
    const tab = this.#tab(id);
    return tab ? this.#info(tab) : null;
  }

  open({ url = 'about:newtab', background = false, index, pinned = false } = {}) {
    const tab = this.#gBrowser.addTrustedTab(url, { index, inBackground: background, pinned });
    if (!background) this.#gBrowser.selectedTab = tab;
    return this.#id(tab);
  }

  close(id) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.removeTab(tab, { animate: false });
  }

  activate(id) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.selectedTab = tab;
  }

  move(id, index) {
    const tab = this.#tab(id);
    if (!tab) return;
    // Newer Firefox takes an options object; older ESR takes a plain index.
    try { this.#gBrowser.moveTabTo(tab, { tabIndex: index }); } catch { this.#gBrowser.moveTabTo(tab, index); }
  }

  pin(id, pinned) {
    const tab = this.#tab(id);
    if (!tab) return;
    if (pinned) this.#gBrowser.pinTab(tab); else this.#gBrowser.unpinTab(tab);
  }

  discard(id) {
    const tab = this.#tab(id);
    if (tab && !tab.selected) this.#gBrowser.discardBrowser(tab);
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { for (const off of this.#listeners) off(); }
}

// Values are stored as JSON strings under vitre.* so any type round trips.
export class FirefoxPrefs {
  #prefs; #prefix; #events = new Emitter(); #observer;

  constructor(Services, prefix = 'vitre.') {
    this.#prefs = Services.prefs;
    this.#prefix = prefix;
    this.#observer = { observe: (_s, _t, name) => {
      const key = name.slice(prefix.length);
      this.#events.emit(key, this.get(key));
    } };
    this.#prefs.addObserver(prefix, this.#observer);
  }

  get(key, fallback) {
    const name = this.#prefix + key;
    if (this.#prefs.getPrefType(name) !== this.#prefs.PREF_STRING) return fallback;
    try { return JSON.parse(this.#prefs.getStringPref(name)); } catch { return fallback; }
  }

  set(key, value) {
    const name = this.#prefix + key;
    if (value === undefined) this.#prefs.clearUserPref(name);
    else this.#prefs.setStringPref(name, JSON.stringify(value));
  }

  on(key, fn) { return this.#events.on(key, fn); }

  dispose() { this.#prefs.removeObserver(this.#prefix, this.#observer); }
}

export function createFirefoxHost(win) {
  const os = win.Services.appinfo.OS;
  return {
    tabs: new FirefoxTabs(win),
    prefs: new FirefoxPrefs(win.Services),
    now: () => Date.now(),
    platform: os === 'Darwin' ? 'mac' : os === 'WINNT' ? 'win' : 'linux',
    pointer: () => requestPointer(win),
  };
}
