// The host contract. The Vitre UI talks only to a host, never to Firefox globals.
// Two implementations exist: MockHost (harness and tests) and the Firefox host in src/hosts/firefox.
//
// A host has:
//   tabs: TabHost
//   prefs: PrefStore
//   now(): number            milliseconds, replaceable in tests
//   platform: 'mac' | 'win' | 'linux'
//   pointer(): Promise<{ x, y, time } | null>    optional: last pointer position in the
//                                               root's client coordinates and when it was seen
//   files: { save(name, text), open() }          optional: native save and open dialogs;
//                                               open() resolves to the file text or null
//   release: { version, latest() }               optional: this build's version and the latest
//                                               release on GitHub (see src/core/updates.mjs)
//
// TabHost
//   list(): TabInfo[]                       in display order, pinned first
//   open({ url, background, index }): id
//   close(id)
//   activate(id)
//   move(id, index)
//   pin(id, pinned)
//   discard(id): boolean                    unload the tab, keep its entry; false if refused
//   on(type, fn): unsubscribe               types: 'open' 'close' 'update' 'move' 'activate'
//
// TabInfo
//   { id, url, title, icon, pinned, active, discarded, loading, audible, sharing, hasFormInput, lastAccessed }
//   loading is true while the tab's page is still loading.
//
// PrefStore
//   get(key, fallback)
//   set(key, value)
//   on(key, fn): unsubscribe                called with the new value

import { Emitter } from './emitter.mjs';

export const TAB_EVENTS = ['open', 'close', 'update', 'move', 'activate'];

export function detectPlatform(ua = globalThis.navigator?.userAgent ?? '') {
  if (/Mac|iPhone|iPad/.test(ua)) return 'mac';
  if (/Win/.test(ua)) return 'win';
  return 'linux';
}

// In memory PrefStore. Pass a storage object (such as localStorage) to persist.
export class MemoryPrefs {
  #values = new Map();
  #events = new Emitter();
  #storage;

  constructor(storage = null, prefix = 'vitre.') {
    this.#storage = storage;
    this.prefix = prefix;
    if (storage) {
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k?.startsWith(prefix)) {
          try { this.#values.set(k.slice(prefix.length), JSON.parse(storage.getItem(k))); } catch { /* ignore bad entry */ }
        }
      }
    }
  }

  get(key, fallback) {
    return this.#values.has(key) ? this.#values.get(key) : fallback;
  }

  set(key, value) {
    if (Object.is(this.#values.get(key), value)) return;
    if (value === undefined) {
      this.#values.delete(key);
      this.#storage?.removeItem(this.prefix + key);
    } else {
      this.#values.set(key, value);
      this.#storage?.setItem(this.prefix + key, JSON.stringify(value));
    }
    this.#events.emit(key, value);
  }

  keys() { return [...this.#values.keys()]; }

  on(key, fn) { return this.#events.on(key, fn); }
}

let nextId = 1;

// In memory TabHost used by the harness and the tests.
export class MockTabs {
  #tabs = [];
  #events = new Emitter();
  #now;

  constructor({ now = () => Date.now() } = {}) {
    this.#now = now;
  }

  list() { return this.#tabs.map(t => ({ ...t })); }

  get(id) {
    const t = this.#tabs.find(x => x.id === id);
    return t ? { ...t } : null;
  }

  open({ url = 'about:blank', title, icon = '', background = false, index, pinned = false } = {}) {
    const tab = {
      id: `t${nextId++}`, url, title: title ?? url, icon, pinned,
      active: false, discarded: false, loading: false, audible: false, sharing: false, hasFormInput: false,
      lastAccessed: this.#now(),
    };
    const firstNormal = this.#tabs.findIndex(t => !t.pinned);
    let at = index ?? this.#tabs.length;
    if (pinned) at = Math.min(at, firstNormal === -1 ? this.#tabs.length : firstNormal);
    else if (firstNormal !== -1) at = Math.max(at, firstNormal);
    else at = this.#tabs.length;
    this.#tabs.splice(at, 0, tab);
    this.#events.emit('open', { ...tab, index: at });
    if (!background || this.#tabs.length === 1) this.activate(tab.id);
    return tab.id;
  }

  close(id) {
    const i = this.#tabs.findIndex(t => t.id === id);
    if (i === -1) return;
    const [tab] = this.#tabs.splice(i, 1);
    this.#events.emit('close', { id });
    if (tab.active && this.#tabs.length) {
      const next = [...this.#tabs].sort((a, b) => b.lastAccessed - a.lastAccessed)[0];
      this.activate(next.id);
    }
  }

  activate(id) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab || tab.active) return;
    for (const t of this.#tabs) {
      // A tab stops being used when it is deactivated, so idle time counts from then.
      if (t.active) { t.active = false; t.lastAccessed = this.#now(); this.#events.emit('update', { ...t }); }
    }
    tab.active = true;
    tab.discarded = false;
    tab.lastAccessed = this.#now();
    this.#events.emit('activate', { ...tab });
  }

  move(id, index) {
    const i = this.#tabs.findIndex(t => t.id === id);
    if (i === -1) return;
    const [tab] = this.#tabs.splice(i, 1);
    const pinnedCount = this.#tabs.filter(t => t.pinned).length;
    const at = tab.pinned ? Math.min(Math.max(index, 0), pinnedCount) : Math.min(Math.max(index, pinnedCount), this.#tabs.length);
    this.#tabs.splice(at, 0, tab);
    this.#events.emit('move', { id, index: at });
  }

  pin(id, pinned) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab || tab.pinned === pinned) return;
    const pinnedCount = this.#tabs.filter(t => t.pinned).length;
    tab.pinned = pinned;
    this.#events.emit('update', { ...tab });
    this.move(id, pinned ? pinnedCount : pinnedCount - 1);
  }

  discard(id) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab || tab.active || tab.discarded) return false;
    tab.discarded = true;
    this.#events.emit('update', { ...tab });
    return true;
  }

  // Test and harness helper: change fields such as title, audible or hasFormInput.
  patch(id, fields) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab) return;
    Object.assign(tab, fields);
    this.#events.emit('update', { ...tab });
  }

  on(type, fn) { return this.#events.on(type, fn); }
}

export function createMockHost({ storage = null, now = () => Date.now(), platform = detectPlatform() } = {}) {
  return { tabs: new MockTabs({ now }), prefs: new MemoryPrefs(storage), now, platform };
}
