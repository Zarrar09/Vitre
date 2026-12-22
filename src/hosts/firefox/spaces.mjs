// Spaces in Firefox (issue #164). Every tab of every space is a tab of the window; those of the
// other spaces are hidden, which Firefox keeps through a restart. Pinned tabs cannot be hidden,
// and belong to all spaces.
//
// Each tab carries the id of its space, and the window the list (src/core/spaces.mjs), as
// SessionStore values, so both come back with the session.

import { Emitter } from '../../core/emitter.mjs';
import { firstSpaces, readSpaces, hasSpace, addSpace, renameSpace, removeSpace, neighbourOf } from '../../core/spaces.mjs';
import { pageSays } from './tab-page.mjs';

const TAB_KEY = 'vitre.space';
const WINDOW_KEY = 'vitre.spaces';
const HIDDEN_BY = 'vitre';   // told apart from tabs an extension hides
const HOME = 'about:newtab';

// An unloaded tab is not empty: its page is only away.
const isEmpty = tab => pageSays(tab, () => tab.isEmpty);

export class FirefoxSpaces {
  #win; #gBrowser; #store;
  #state = firstSpaces();
  #events = new Emitter('change');
  #offs = [];
  #busy = false;

  constructor(win) {
    this.#win = win;
    this.#gBrowser = win.gBrowser;
    this.#store = win.SessionStore;
    this.#on('TabOpen', e => this.#opened(e.target));
    this.#on('TabSelect', e => this.#follow(e.target));
    this.#on('TabUnpinned', e => this.#assign(e.target, this.#state.current));
    // A restored tab brings its space with it, which arrives after the tab.
    this.#on('SSTabRestoring', e => this.#settle(e.target));
    this.#on('SSWindowStateReady', () => this.#load());
    this.#guardLastTab();
    this.#load();
  }

  get list() { return this.#state.list; }
  get current() { return this.#state.current; }
  // While tabs are being shown and hidden; the 'change' after it covers them all.
  get busy() { return this.#busy; }

  // '' for a pinned tab, which is in every space.
  spaceOf(tab) {
    if (tab.pinned) return '';
    const id = this.#store.getCustomTabValue(tab, TAB_KEY);
    return hasSpace(this.#state, id) ? id : this.#state.current;
  }

  // Whether a tab is hidden because its space is not on screen.
  isAway(tab) { return tab.hidden && this.#store.getCustomTabValue(tab, 'hiddenBy') === HIDDEN_BY; }

  switchTo(id) {
    if (id === this.#state.current || !hasSpace(this.#state, id)) return;
    this.#change(() => this.#enter(id));
  }

  // Adds a space and goes there.
  add(name) {
    const next = addSpace(this.#state, name);
    if (next === this.#state) return null;
    const { id } = next.list.at(-1);
    this.#change(() => { this.#state = next; this.#enter(id); });
    return id;
  }

  rename(id, name) { this.#change(() => { this.#state = renameSpace(this.#state, id, name); }); }

  // Its tabs move to the space next to it, so nothing is lost. An empty one is not worth keeping,
  // and six removed spaces would leave six of them there.
  remove(id) {
    const to = neighbourOf(this.#state, id);
    if (!to) return;
    this.#change(() => {
      const tabs = this.#tabsOf(id), empty = tabs.filter(isEmpty);
      if (empty.includes(this.#gBrowser.selectedTab)) this.#gBrowser.selectedTab = this.#latest(id, empty) ?? this.#latest(to) ?? empty[0];
      for (const tab of tabs) {
        if (isEmpty(tab) && !tab.selected) this.#gBrowser.removeTab(tab, { animate: false });
        else this.#assign(tab, to);
      }
      this.#state = removeSpace(this.#state, id);
      this.#apply();
    });
  }

  // Moves a tab, with the tiles it is on screen with, to another space, and stays in this one.
  take(tab, id) {
    if (tab.pinned || !hasSpace(this.#state, id) || this.spaceOf(tab) === id) return;
    this.#change(() => {
      const moving = tab.splitview?.tabs ?? [tab];
      if (moving.includes(this.#gBrowser.selectedTab)) this.#gBrowser.selectedTab = this.#latest(this.#state.current, moving) ?? this.#home();
      for (const t of moving) {
        t.owner = null;   // closing it must not lead back to the space it came from
        this.#assign(t, id);
      }
      this.#apply();
    });
  }

  on(type, fn) { return this.#events.on(type, fn); }

  // ---- Inside

  #change(fn) {
    if (this.#busy) { fn(); return; }
    this.#busy = true;
    try { fn(); } finally { this.#busy = false; }
    this.#store.setCustomWindowValue(this.#win, WINDOW_KEY, JSON.stringify(this.#state));
    this.#events.emit('change', { current: this.current });
  }

  #enter(id) {
    this.#state = { ...this.#state, current: id };
    this.#gBrowser.selectedTab = this.#latest(id) ?? this.#home();
    this.#apply();
  }

  // Shows the tabs of the current space and hides the rest.
  #apply() {
    for (const tab of this.#gBrowser.tabs) {
      if (tab.pinned || tab.closing) continue;
      if (this.spaceOf(tab) === this.#state.current) { if (this.isAway(tab)) this.#gBrowser.showTab(tab); }
      else this.#gBrowser.hideTab(tab, HIDDEN_BY);
    }
  }

  #tabsOf(id) { return [...this.#gBrowser.tabs].filter(t => !t.pinned && !t.closing && this.spaceOf(t) === id); }

  // The tab of a space used last.
  #latest(id, except = []) {
    return this.#tabsOf(id).filter(t => !except.includes(t)).sort((a, b) => b.lastAccessed - a.lastAccessed)[0] ?? null;
  }

  #home() { return this.#gBrowser.addTrustedTab(HOME, { inBackground: true, skipAnimation: true }); }

  #assign(tab, id) { this.#store.setCustomTabValue(tab, TAB_KEY, id); }

  // A new tab goes where the one that opened it is, or else into the current space.
  #opened(tab) {
    if (tab.pinned) return;
    const from = tab.openerTab && !tab.openerTab.pinned ? this.spaceOf(tab.openerTab) : this.#state.current;
    this.#assign(tab, from);
    if (from !== this.#state.current) this.#win.queueMicrotask(() => this.#settle(tab));
  }

  // Going to a tab of another space, from search or the notch, goes to that space.
  #follow(tab) {
    if (this.#busy || tab.pinned) return;
    const id = this.spaceOf(tab);
    if (id !== this.#state.current) this.#change(() => { this.#state = { ...this.#state, current: id }; this.#apply(); });
  }

  #settle(tab) {
    if (tab.closing || tab.pinned || !tab.isConnected) return;
    if (tab.selected) { this.#follow(tab); return; }
    if (!hasSpace(this.#state, this.#store.getCustomTabValue(tab, TAB_KEY))) this.#assign(tab, this.#state.current);
    const here = this.spaceOf(tab) === this.#state.current;
    if (here === !this.isAway(tab)) return;
    this.#change(() => (here ? this.#gBrowser.showTab(tab) : this.#gBrowser.hideTab(tab, HIDDEN_BY)));
  }

  #load() {
    let saved = null;
    try { saved = JSON.parse(this.#store.getCustomWindowValue(this.#win, WINDOW_KEY) || 'null'); } catch { /* start with one */ }
    if (saved) this.#change(() => {
      this.#state = readSpaces(saved);
      const front = this.#gBrowser.selectedTab;
      if (!front.pinned) this.#state = { ...this.#state, current: this.spaceOf(front) };
      this.#apply();
    });
    for (const tab of this.#gBrowser.tabs) if (!tab.pinned && !this.#store.getCustomTabValue(tab, TAB_KEY)) this.#assign(tab, this.#state.current);
  }

  // Firefox closes the window with its last visible tab, and the tabs of the other spaces would
  // go with it. So a space whose last tab closes gets a start page first.
  #guardLastTab() {
    const gBrowser = this.#gBrowser;
    const { removeTab } = gBrowser;
    const guarded = (tab, ...rest) => {
      const others = [...gBrowser.tabs].filter(t => t !== tab && !t.closing);
      if (!tab.closing && !tab.hidden && others.length && others.every(t => t.hidden) && others.some(t => this.isAway(t))) gBrowser.selectedTab = this.#home();
      return removeTab.call(gBrowser, tab, ...rest);
    };
    gBrowser.removeTab = guarded;
    this.#offs.push(() => { if (gBrowser.removeTab === guarded) delete gBrowser.removeTab; });
  }

  #on(type, fn) {
    this.#win.addEventListener(type, fn);
    this.#offs.push(() => this.#win.removeEventListener(type, fn));
  }

  dispose() { for (const off of this.#offs) off(); }
}
