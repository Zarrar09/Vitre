// The tabs and windows that were closed lately, which Firefox keeps with the session: the host
// contract's ClosedTabHost (src/core/host.mjs, issue #231).

import { Emitter } from '../../core/emitter.mjs';
import { pageIcon } from './icons.mjs';

const CHANGED = 'sessionstore-closed-objects-changed';

// What Firefox saved of a tab -> the page it was on.
function pageOf({ entries = [], index = entries.length }, title = '') {
  const entry = entries[index - 1] ?? entries.at(-1);
  return { url: entry?.url ?? '', title: title || entry?.title || '' };
}

export class FirefoxClosedTabs {
  #win; #private;
  #events = new Emitter('change');
  #watching = false;
  #changed = () => this.#events.emit('change');

  // A private window has only what was closed in private windows, and those keep nothing once closed.
  constructor(win, { isPrivate = false } = {}) {
    this.#win = win;
    this.#private = isPrivate;
  }

  recent() {
    const { SessionStore: store } = this.#win;
    const tabs = store.getClosedTabData(this.#win).map(({ closedId, closedAt, title, state }) => ({ id: closedId, time: closedAt, pages: [pageOf(state, title)] }));
    const windows = this.#windows().map(({ closedId, closedAt, title, selected = 1, tabs: open }) => {
      const pages = open.map(tab => pageOf(tab)), [front] = pages.splice(selected - 1, 1);
      return { id: closedId, time: closedAt, pages: [{ ...front, title: front?.title || title }, ...pages] };
    });
    return [...tabs, ...windows].filter(({ pages }) => pages[0].url).sort((a, b) => b.time - a.time)
      .map(item => ({ ...item, icon: pageIcon(item.pages[0].url) }));
  }

  // Into this window, also when it was closed in another one.
  reopen(id) { this.#win.SessionStore.undoCloseById(id, this.#private, this.#win); }

  forget(id) {
    const { SessionStore: store } = this.#win;
    if (this.#windows().some(w => w.closedId === id)) store.forgetClosedWindowById(id);
    else store.forgetClosedTabById(id, { includePrivate: this.#private });
  }

  forgetAll() { for (const { id } of this.recent()) this.forget(id); }

  #windows() { return this.#private ? [] : this.#win.SessionStore.getClosedWindowData(); }

  // Firefox tells the whole browser, so it is only listened to once someone asks here.
  on(type, fn) {
    if (!this.#watching) this.#win.Services.obs.addObserver(this.#changed, CHANGED);
    this.#watching = true;
    return this.#events.on(type, fn);
  }

  dispose() { if (this.#watching) this.#win.Services.obs.removeObserver(this.#changed, CHANGED); }
}
