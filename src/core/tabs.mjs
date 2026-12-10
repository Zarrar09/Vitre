// The tab model shared by the sidebar and the launcher.
// It mirrors the host's tabs, keeps a most recently used order, and emits one
// 'change' event per host event with the ids that changed, so views can update by key.

import { Emitter } from './emitter.mjs';
import { TAB_EVENTS } from './host.mjs';

const FIELDS = ['url', 'title', 'icon', 'pinned', 'active', 'discarded', 'audible', 'sharing', 'hasFormInput', 'lastAccessed'];

export class TabModel {
  #host;
  #byId = new Map();
  #order = [];
  #mru = [];
  #events = new Emitter();
  #unsubs = [];

  constructor(tabHost) {
    this.#host = tabHost;
    this.#sync();
    this.#mru = [...this.#byId.values()].sort((a, b) => b.lastAccessed - a.lastAccessed).map(t => t.id);
    for (const type of TAB_EVENTS) {
      this.#unsubs.push(tabHost.on(type, detail => this.#onHost(type, detail)));
    }
  }

  #sync() {
    const fresh = this.#host.list();
    const changed = [], added = [], removed = [];
    const seen = new Set();
    for (const t of fresh) {
      seen.add(t.id);
      const old = this.#byId.get(t.id);
      if (!old) added.push(t.id);
      else if (FIELDS.some(f => old[f] !== t[f])) changed.push(t.id);
      this.#byId.set(t.id, Object.freeze({ ...t }));
    }
    for (const id of this.#byId.keys()) {
      if (!seen.has(id)) { this.#byId.delete(id); removed.push(id); }
    }
    const order = fresh.map(t => t.id);
    const moved = order.length !== this.#order.length || order.some((id, i) => id !== this.#order[i]);
    this.#order = order;
    return { added, removed, changed, moved };
  }

  #onHost(type, detail) {
    const diff = this.#sync();
    if (type === 'activate' && detail?.id) {
      this.#mru = [detail.id, ...this.#mru.filter(id => id !== detail.id)];
    }
    for (const id of diff.added) if (!this.#mru.includes(id)) this.#mru.push(id);
    if (diff.removed.length) this.#mru = this.#mru.filter(id => this.#byId.has(id));
    this.#events.emit('change', { type, ...diff });
  }

  get host() { return this.#host; }
  get size() { return this.#order.length; }

  get(id) { return this.#byId.get(id) ?? null; }
  list() { return this.#order.map(id => this.#byId.get(id)); }
  pinned() { return this.list().filter(t => t.pinned); }
  unpinned() { return this.list().filter(t => !t.pinned); }
  active() { return this.list().find(t => t.active) ?? null; }
  indexOf(id) { return this.#order.indexOf(id); }

  // Most recently used first. The active tab is always first.
  mru() { return this.#mru.map(id => this.#byId.get(id)).filter(Boolean); }

  // Tab used before the active one, for quick switching.
  previous() { return this.mru()[1] ?? null; }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { for (const u of this.#unsubs) u(); }
}
