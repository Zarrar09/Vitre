// The tab model shared by the sidebar and the launcher.
// It mirrors the host's tabs, keeps a most recently used order, and emits one
// 'change' event per host event with the ids that changed, so views can update by key.
//
// Most host events are attribute updates of one tab (title, icon, loading state), which
// Firefox fires many times per page load. Those patch one snapshot instead of re-reading
// every tab, so the cost of an update does not grow with the number of tabs.

import { Emitter } from './emitter.mjs';
import { isHomePage } from './address.mjs';
import { TAB_EVENTS } from './host.mjs';

const FIELDS = ['url', 'title', 'icon', 'pinned', 'active', 'discarded', 'loading', 'audible', 'sharing', 'lastAccessed', 'notch', 'muted', 'split', 'beside', 'space', 'away', 'written', 'picked', 'container'];

// Whether a tab shows Vitre's home and no page. One that is loading its first page, or that another
// page writes into, has an empty address too.
export const isHome = tab => !!tab && isHomePage(tab.url) && !tab.written && !tab.loading;

export class TabModel {
  #host;
  #byId = new Map();
  #order = [];
  #mru = [];
  #atHome = new Set();   // ids, see showsHome()
  #events = new Emitter('change');
  #unsubs = [];

  constructor(tabHost) {
    this.#host = tabHost;
    this.#sync();
    // The active tab first, then the rest by when they were last used.
    this.#mru = [...this.#byId.values()]
      .sort((a, b) => (b.active - a.active) || (b.lastAccessed - a.lastAccessed))
      .map(t => t.id);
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
      // A tab that leaves for another space, or comes from one, leaves or joins the list.
      if (!old || (old.away && !t.away)) { if (!t.away) added.push(t.id); }
      else if (!old.away && t.away) removed.push(t.id);
      else if (FIELDS.some(f => old[f] !== t[f])) changed.push(t.id);
      this.#keep(t);
    }
    for (const id of this.#byId.keys()) {
      if (!seen.has(id)) { this.#byId.delete(id); this.#atHome.delete(id); removed.push(id); }
    }
    const order = fresh.map(t => t.id);
    const moved = order.length !== this.#order.length || order.some((id, i) => id !== this.#order[i]);
    this.#order = order;
    return { added, removed, changed, moved };
  }

  #keep(tab) {
    this.#byId.set(tab.id, Object.freeze({ ...tab }));
    if (isHome(tab)) this.#atHome.add(tab.id);
    else if (!isHomePage(tab.url) || tab.written) this.#atHome.delete(tab.id);
  }

  // A single tab update that leaves the order alone. Returns null when a full sync is needed.
  #patch(detail) {
    const old = detail?.id != null ? this.#byId.get(detail.id) : null;
    if (!old || old.pinned !== detail.pinned || !old.away !== !detail.away) return null;
    const changed = FIELDS.some(f => old[f] !== detail[f]);
    if (changed) this.#keep({ ...old, ...pick(detail) });
    return { added: [], removed: [], changed: changed ? [detail.id] : [], moved: false };
  }

  #onHost(type, detail) {
    const diff = (type === 'update' && this.#patch(detail)) || this.#sync();
    if (type === 'update' && !diff.changed.length && !diff.added.length && !diff.removed.length && !diff.moved) return;
    if (type === 'activate' && detail?.id) {
      this.#mru = [detail.id, ...this.#mru.filter(id => id !== detail.id)];
    }
    // Those of the other spaces too, which are not among the added ones.
    const known = new Set(this.#mru);
    for (const id of this.#order) if (!known.has(id)) this.#mru.push(id);
    if (diff.removed.length) this.#mru = this.#mru.filter(id => this.#byId.has(id));
    this.#events.emit('change', { type, ...diff });
  }

  get host() { return this.#host; }
  get size() { return this.list().length; }

  get(id) { return this.#byId.get(id) ?? null; }
  // The tabs of the space on screen, which is all of them where there are no spaces (issue #164).
  list() { return this.all().filter(t => !t.away); }
  // Those of every space.
  all() { return this.#order.map(id => this.#byId.get(id)); }
  pinned() { return this.list().filter(t => t.pinned); }
  unpinned() { return this.list().filter(t => !t.pinned); }
  // Those picked together, or none (issue #220).
  picked() { return this.list().filter(t => t.picked); }
  active() { return this.list().find(t => t.active) ?? null; }

  // The tab in front when it is Vitre's home, which a page then opens in, or null.
  home() { const tab = this.active(); return isHome(tab) ? tab : null; }

  // Whether a tab has Vitre's home on the screen: one that is sent to a page from there keeps it until
  // the page has come, which takes as long as its site does. One opened with a page never has it.
  showsHome(tab = this.active()) { return !!tab && this.#atHome.has(tab.id); }

  // What the window has left when a tab leaves it, which takes along all of its split and, when it
  // is one of those that are picked, all of them.
  othersThan(id) {
    const { split, picked } = this.get(id) ?? {};
    return this.all().filter(t => t.id !== id && !(split && t.split === split) && !(picked && t.picked));
  }

  indexOf(id) { return this.list().findIndex(t => t.id === id); }

  // Where a tab goes, counted without itself, to come right before or after another one. With
  // neither it is the only one of its section, pinned or not.
  indexBeside(id, { before, after }) {
    const rest = this.list().filter(t => t.id !== id), at = other => rest.findIndex(t => t.id === other);
    if (before) return at(before);
    return after ? at(after) + 1 : rest.filter(t => t.pinned).length;
  }

  // Most recently used first. The active tab is always first.
  mru() { return this.allMru().filter(t => !t.away); }
  allMru() { return this.#mru.map(id => this.#byId.get(id)).filter(Boolean); }

  // Tab used before the active one, for quick switching.
  previous() { return this.mru()[1] ?? null; }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { for (const u of this.#unsubs) u(); }
}

function pick(detail) {
  const out = {};
  for (const f of FIELDS) if (f in detail) out[f] = detail[f];
  return out;
}
