// Something Vitre remembers of one tab, kept with the session as a SessionStore value. A copy of a
// tab takes the saved values of the first along, and would be pinned to the notch beside it
// (issue #298). So a mark holds the moment it was made, by which a copy's is known and dropped.

let last = 0;
// No two are the same, even of tabs marked at once.
export const moment = () => (last = Math.max(Date.now(), last + 1));

export class TabMark {
  #win; #key; #off;

  constructor(win, key) {
    this.#win = win;
    this.#key = key;
    // Firefox has given a restored or copied tab its values just before this.
    const container = win.gBrowser.tabContainer, fn = e => this.#dropCopied(e.target);
    container.addEventListener('SSTabRestoring', fn);
    this.#off = () => container.removeEventListener('SSTabRestoring', fn);
  }

  // When it was made, 0 for a tab without it, and what was put there with it.
  since(tab) { return Number(this.#read(tab).split(' ')[0]) || 0; }
  detail(tab) { return this.#read(tab).split(' ')[1] ?? ''; }

  put(tab, detail = '') { this.#write(tab, moment(), detail); }
  // As if it had been made at that moment, which no other tab may have.
  date(tab, since) { this.#write(tab, since, this.detail(tab)); }
  drop(tab) { this.#win.SessionStore?.deleteCustomTabValue(tab, this.#key); }

  #write(tab, since, detail) { this.#win.SessionStore?.setCustomTabValue(tab, this.#key, `${since} ${detail}`.trim()); }

  #read(tab) {
    try { return this.#win.SessionStore?.getCustomTabValue(tab, this.#key) || ''; } catch { return ''; }
  }

  #dropCopied(tab) {
    const since = this.since(tab);
    if (since && this.#win.gBrowser.tabs.some(t => t !== tab && !t.closing && this.since(t) === since)) this.drop(tab);
  }

  dispose() { this.#off(); }
}
