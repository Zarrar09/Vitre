import { Emitter } from '../../core/emitter.mjs';
import { pageIcon } from './icons.mjs';

// Bookmarks through PlacesUtils, so sync, import and the Library window all see the same
// data. Folders are fetched one level at a time when asked for; icons are page-icon: URLs,
// which Firefox answers from its favicon cache without fetching anything.
const BOOKMARK_TOPICS = ['bookmark-added', 'bookmark-removed', 'bookmark-moved', 'bookmark-title-changed', 'bookmark-url-changed', 'favicon-changed'];
const PREVIEW_LOOKS_AT = 6;   // of a folder's items, to find the few bookmarks its pile shows

export class FirefoxBookmarks {
  #places; #tabs; #events = new Emitter('change'); #listener; #transactions;
  #withIcon = new Set();    // addresses known to have an icon
  #iconless = new Map();    // address without one yet -> the folders it was seen in

  // transactions(): Firefox's PlacesTransactions, loaded when something is first removed.
  constructor(PlacesUtils, tabs, transactions = null) {
    this.#places = PlacesUtils;
    this.#tabs = tabs;
    this.#transactions = transactions;
    const bookmarks = PlacesUtils.bookmarks;
    this.roots = { toolbar: bookmarks.toolbarGuid, menu: bookmarks.menuGuid, other: bookmarks.unfiledGuid };
    this.#listener = events => {
      const folders = new Set(), removed = [], added = [];
      for (const e of events) {
        if (e.type === 'favicon-changed') {
          for (const folder of this.#iconless.get(e.url) ?? []) folders.add(folder);
          this.#iconless.delete(e.url);
          continue;
        }
        if (e.isTagging) continue;
        if (e.parentGuid) folders.add(e.parentGuid);
        if (e.oldParentGuid) folders.add(e.oldParentGuid);
        if (e.type === 'bookmark-removed') removed.push(e.guid);
        if (e.type === 'bookmark-added' && e.url) added.push({ id: e.guid, parentId: e.parentGuid, url: e.url });
      }
      if (folders.size || removed.length) this.#events.emit('change', { folders: [...folders], removed, added });
    };
    PlacesUtils.observers.addListener(BOOKMARK_TOPICS, this.#listener);
  }

  #node(r) {
    const bookmarks = this.#places.bookmarks;
    const url = r.url ? String(r.url.href ?? r.url) : '';
    const type = r.type === bookmarks.TYPE_FOLDER ? 'folder' : r.type === bookmarks.TYPE_SEPARATOR ? 'separator' : 'bookmark';
    return { id: r.guid, parentId: r.parentGuid, index: r.index, type, title: r.title ?? '', url, icon: pageIcon(url), childCount: r.childCount ?? 0 };
  }

  async children(folderId) {
    const out = [];
    await this.#places.bookmarks.fetch({ parentGuid: folderId }, r => out.push(this.#node(r)));
    return this.#checkIcons(out.sort((x, y) => x.index - y.index));
  }

  // The first few are asked for by place, so a folder of thousands is not read for its pile.
  async preview(folderId, limit = 3) {
    const found = await Promise.all(Array.from({ length: PREVIEW_LOOKS_AT }, (_, index) =>
      this.#places.bookmarks.fetch({ parentGuid: folderId, index }).catch(() => null)));
    return this.#checkIcons(found.filter(Boolean).map(r => this.#node(r)).filter(n => n.type === 'bookmark').slice(0, limit));
  }

  // Firefox draws the same globe for every page it has no icon for. Those get '' instead, so
  // each is drawn with its own letter, until the page's icon arrives. Firefox tells when it does,
  // so each address is asked about once.
  async #checkIcons(nodes) {
    const { favicons } = this.#places;
    if (!favicons?.getFaviconForPage) return nodes;
    await Promise.all(nodes.map(async n => {
      if (!n.icon || this.#withIcon.has(n.url)) return;
      const seenIn = this.#iconless.get(n.url);
      if (seenIn) { seenIn.add(n.parentId); n.icon = ''; return; }
      const icon = await Promise.resolve().then(() => favicons.getFaviconForPage(this.#places.toURI(n.url))).catch(() => null);
      if (icon) { this.#withIcon.add(n.url); return; }
      this.#iconless.set(n.url, (this.#iconless.get(n.url) ?? new Set()).add(n.parentId));
      n.icon = '';
    }));
    return nodes;
  }

  async get(id) {
    const row = await this.#places.bookmarks.fetch(id);
    return row ? this.#node(row) : null;
  }

  async insert({ parentId, url, title = '', index }) {
    const bookmarks = this.#places.bookmarks;
    const row = await bookmarks.insert({ parentGuid: parentId, url, title, index: index ?? bookmarks.DEFAULT_INDEX });
    return row.guid;
  }

  async createFolder({ parentId, title = '', index }) {
    const bookmarks = this.#places.bookmarks;
    const row = await bookmarks.insert({ parentGuid: parentId, type: bookmarks.TYPE_FOLDER, title, index: index ?? bookmarks.DEFAULT_INDEX });
    return row.guid;
  }

  async move(id, { parentId, index }) {
    await this.#places.bookmarks.update({ guid: id, parentGuid: parentId, index: index ?? this.#places.bookmarks.DEFAULT_INDEX });
  }

  async rename(id, title) { await this.#places.bookmarks.update({ guid: id, title }); }

  // Through Firefox's own undo history, so undoing brings back tags, dates and all that was
  // in a folder. It only undoes this removal, never something done after it.
  async remove(id) { return this.#removeAll([id]); }

  async removePage(url) {
    const guids = [];
    await this.#places.bookmarks.fetch({ url }, b => guids.push(b.guid));
    return guids.length ? this.#removeAll(guids) : null;
  }

  async #removeAll(guids) {
    const history = this.#transactions();
    const removal = history.Remove({ guids });
    await removal.transact();
    return async () => { if (history.topUndoEntry?.includes(removal)) await history.undo(); };
  }

  // Bookmarklets and place: queries do not open as pages, so they are skipped.
  async open(id, { background = false, index, pinned = false, tab = null } = {}) {
    const node = await this.get(id);
    if (!node?.url || /^(javascript|place):/i.test(node.url)) return null;
    if (tab) return this.#tabs.load(tab, node.url);
    return this.#tabs.open({ url: node.url, background, index, pinned });
  }

  // Places' own matching, the same as for bookmarks in the address bar.
  async search(query, limit = 20) {
    const found = await this.#places.bookmarks.search(query);
    return this.#checkIcons(found.filter(r => r.url).slice(0, limit).map(r => this.#node(r)));
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { this.#places.observers.removeListener(BOOKMARK_TOPICS, this.#listener); }
}
