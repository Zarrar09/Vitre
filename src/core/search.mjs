// Search across open tabs, bookmarks and history, for the search launcher (issue #52).
//
// Open tabs are ranked here at once, so they are on screen the frame after a key press.
// Bookmarks and history come from the host and arrive a little later; a newer query makes
// the answers for older ones stale, and those are dropped. A page shows once: an open tab
// hides its bookmark and history entries, and a bookmark hides its history entry.
//
// A sign in front keeps to one group, with the signs Firefox's address bar has for it:
// * bookmarks, % open tabs, ^ history. There each page shows, open or not.

import { brief } from './address.mjs';
import { rankTabs } from './fuzzy.mjs';

export const SEARCH_GROUPS = [['tabs', 'Open tabs'], ['bookmarks', 'Bookmarks'], ['history', 'History']];

const SCOPES = { '*': 'bookmarks', '%': 'tabs', '^': 'history' };

const SAFE_URL = /^(https?|file|ftp|about|moz-extension):/i;

// Compares pages without their fragment and a trailing slash.
export function pageKey(url) {
  return String(url ?? '').replace(/#.*$/, '').replace(/\/$/, '');
}

// What was typed, as the group to keep to, or null for all of them, and the words to find.
export function readQuery(text) {
  const typed = String(text ?? '').trim(), scope = SCOPES[typed[0]] ?? null;
  return { scope, query: scope ? typed.slice(1).trim() : typed };
}

export class Search {
  #model; #bookmarks; #history; #delay; #limit;
  #gen = 0; #timer = null;

  // model: the TabModel. bookmarks, history: the host's (src/core/host.mjs), or null.
  // delay: how long typing must pause before the host is asked, in ms.
  // limit: the most results per group; with an empty query, tabs show up to twice that.
  constructor({ model, bookmarks = null, history = null, delay = 60, limit = 12 }) {
    this.#model = model;
    this.#bookmarks = bookmarks;
    this.#history = history;
    this.#delay = delay;
    this.#limit = limit;
  }

  get sources() { return { bookmarks: !!this.#bookmarks?.search, history: !!this.#history?.search }; }

  // Calls onResults at once with the open tabs, then once more when bookmarks and history
  // are in. Results: { query, scope, tabs, bookmarks, history, pending }, each item
  // { kind, id, title, url, icon, indices } where indices mark the matched title letters.
  query(text, onResults) {
    const gen = ++this.#gen;
    clearTimeout(this.#timer);
    this.#timer = null;
    const { scope, query } = readQuery(text);
    const wants = group => !scope || scope === group;
    // One group has the room of two.
    const limit = scope || !query ? this.#limit * 2 : this.#limit;
    const ranked = wants('tabs') ? rankTabs(query, this.#model.allMru()) : [];
    const tabs = ranked.slice(0, limit).map(({ tab, titleIndices }) => ({
      kind: 'tab', id: tab.id, title: tab.title || tab.url, url: tab.url, icon: tab.icon, indices: titleIndices,
    }));
    const askBookmarks = this.sources.bookmarks && wants('bookmarks'), askHistory = this.sources.history && wants('history');
    const asks = query && (askBookmarks || askHistory);
    onResults({ query, scope, tabs, bookmarks: [], history: [], pending: !!asks });
    if (!asks) return;

    this.#timer = setTimeout(async () => {
      this.#timer = null;
      const ask = (source, fn) => (source ? fn().catch(() => []) : Promise.resolve([]));
      const [marks, visits] = await Promise.all([
        ask(askBookmarks, () => this.#bookmarks.search(query, this.#limit * 2)),
        ask(askHistory, () => this.#history.search(query, this.#limit * 2)),
      ]);
      if (gen !== this.#gen) return;
      const seen = new Set(scope ? [] : this.#model.all().map(t => pageKey(t.url)));
      const keep = (list, kind) => {
        const out = [];
        for (const item of list) {
          if (out.length >= limit) break;
          const key = pageKey(item.url);
          if (!SAFE_URL.test(item.url ?? '') || seen.has(key)) continue;
          seen.add(key);
          out.push({ kind, id: item.id ?? item.url, title: brief(item.title || item.url), url: item.url, icon: item.icon ?? '', indices: [] });
        }
        return out;
      };
      const bookmarks = keep(marks, 'bookmark');
      const history = keep(visits, 'history');
      onResults({ query, scope, tabs, bookmarks, history, pending: false });
    }, this.#delay);
  }

  // Drops any answer still on its way.
  cancel() {
    this.#gen++;
    clearTimeout(this.#timer);
    this.#timer = null;
  }
}
