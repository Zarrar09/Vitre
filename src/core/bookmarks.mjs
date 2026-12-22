// The bookmark tree shown in the sidebar. It mirrors one root folder of the host's
// bookmarks and the folders the user has opened below it, nothing more: a folder's
// children are fetched when it is expanded and dropped again when it is collapsed, so
// a large bookmark collection costs nothing until it is looked at.
//
// Host changes name the folders whose children changed. Only folders that are loaded
// are fetched again, batched so a burst of changes (an import, a sync) costs one fetch
// per folder, and one at a time: what changes during a fetch is fetched once more after it.
// One 'change' event follows each batch.

import { Emitter } from './emitter.mjs';

export const BOOKMARK_ROOTS = ['toolbar', 'menu', 'other'];

const OTHER_ROOTS = [['menu', 'Bookmarks menu'], ['other', 'Other bookmarks']];

export class BookmarkTree {
  #host;
  #root = '';
  #loaded = new Map();      // folder id -> BookmarkNode[]
  #loading = new Map();     // folder id -> generation of the fetch in flight
  #pending = new Map();     // folder id -> promise of that fetch
  #expanded = new Set();
  #stale = new Set();
  #again = new Set();       // folders that changed while they were being read
  #flush = null;
  #gen = 0;
  #events = new Emitter('change');
  #off;

  // host: a BookmarkHost (src/core/host.mjs). root: one of BOOKMARK_ROOTS.
  constructor(host, { root = 'toolbar' } = {}) {
    this.#host = host;
    this.#off = host.on('change', detail => this.#onHost(detail));
    this.setRoot(root);
  }

  get host() { return this.#host; }
  get rootId() { return this.#root; }

  // Shows another root folder. Everything loaded for the old one is let go.
  setRoot(name) {
    const id = this.#host.roots[name] ?? this.#host.roots.toolbar;
    if (id === this.#root) return this.ready();
    this.#root = id;
    this.#loaded.clear();
    this.#loading.clear();
    this.#pending.clear();
    this.#again.clear();
    this.#expanded.clear();
    this.#events.emit('change', {});
    return this.#load(id);
  }

  // Resolves once every wanted folder has been fetched.
  async ready() {
    while (this.#loading.size || this.#flush) {
      await this.#flush;
      await Promise.all([...this.#loading.keys()].map(id => this.#pending.get(id)));
    }
  }

  #wanted(id) { return id === this.#root || this.#expanded.has(id); }

  #load(id) {
    const gen = ++this.#gen;
    this.#loading.set(id, gen);
    const fetched = this.#host.children(id).catch(() => []);
    const p = (this.#showsOtherRoots(id) ? fetched.then(nodes => this.#withOtherRoots(nodes)) : fetched).then(nodes => {
      if (this.#loading.get(id) !== gen) return;
      this.#loading.delete(id);
      this.#pending.delete(id);
      const again = this.#again.delete(id);
      if (!this.#wanted(id)) return;
      this.#loaded.set(id, nodes.map(n => Object.freeze({ ...n })));
      // A folder that is gone or no longer a folder cannot stay open.
      for (const e of this.#expanded) if (!this.#reachable(e)) this.#expanded.delete(e);
      this.#events.emit('change', { folders: [id] });
      if (again) return this.#load(id);
    });
    this.#pending.set(id, p);
    return p;
  }

  #reload(id) {
    if (!this.#loading.has(id)) return this.#load(id);
    this.#again.add(id);
    return this.#pending.get(id);
  }

  // Under the toolbar folder, the bookmarks menu and other bookmarks follow as folders when
  // they hold anything: bookmarks imported from other browsers often land there (#104).
  #showsOtherRoots(id) { return id === this.#root && id === this.#host.roots.toolbar; }

  async #withOtherRoots(nodes) {
    const extra = [];
    for (const [name, title] of OTHER_ROOTS) {
      const id = this.#host.roots[name];
      if (!id || id === this.#root) continue;
      const kids = await this.#host.children(id).catch(() => []);
      if (kids.length) extra.push({ id, parentId: this.#root, index: nodes.length + extra.length, type: 'folder', title, url: '', icon: '', childCount: kids.length, root: true });
    }
    return [...nodes, ...extra];
  }

  #reachable(id) {
    if (id === this.#root) return true;
    for (const [folder, nodes] of this.#loaded) {
      if (nodes.some(n => n.id === id && n.type === 'folder')) return this.#reachable(folder);
    }
    return false;
  }

  #onHost({ folders = [], removed = [] } = {}) {
    for (const id of removed) {
      if (this.#expanded.has(id)) this.#collapse(id);
    }
    for (const id of folders) if (this.#loaded.has(id) || this.#loading.has(id)) this.#stale.add(id);
    if (this.#showsOtherRoots(this.#root) && folders.some(id => OTHER_ROOTS.some(([name]) => this.#host.roots[name] === id))) this.#stale.add(this.#root);
    if (!this.#stale.size || this.#flush) return;
    this.#flush = Promise.resolve().then(() => {
      this.#flush = null;
      const ids = [...this.#stale];
      this.#stale.clear();
      return Promise.all(ids.filter(id => this.#wanted(id)).map(id => this.#reload(id)));
    });
  }

  // Children of a loaded folder, or null while it has not been fetched.
  children(id) { return this.#loaded.get(id) ?? null; }

  find(id) {
    for (const nodes of this.#loaded.values()) {
      const node = nodes.find(x => x.id === id);
      if (node) return node;
    }
    return null;
  }

  isExpanded(id) { return this.#expanded.has(id); }

  expand(id) {
    if (this.#expanded.has(id)) return this.#pending.get(id) ?? Promise.resolve();
    this.#expanded.add(id);
    this.#events.emit('change', { folders: [id] });
    return this.#load(id);
  }

  collapse(id) {
    if (!this.#expanded.has(id)) return;
    this.#collapse(id);
    this.#events.emit('change', { folders: [id] });
  }

  // Forgets a folder and everything below it.
  #collapse(id) {
    this.#expanded.delete(id);
    const nodes = this.#loaded.get(id) ?? [];
    this.#loaded.delete(id);
    this.#loading.delete(id);
    this.#pending.delete(id);
    for (const n of nodes) if (n.type === 'folder' && this.#expanded.has(n.id)) this.#collapse(n.id);
  }

  toggle(id) { return this.#expanded.has(id) ? this.collapse(id) : this.expand(id); }

  // The visible rows in display order, for a flat tree view:
  // { node, level (1 based), size, pos (1 based), expanded, loading }.
  // Separators are rows too, but size and pos count only the items around them.
  rows() {
    const out = [];
    const walk = (folder, level) => {
      const nodes = this.#loaded.get(folder);
      if (!nodes) return;
      const size = nodes.filter(n => n.type !== 'separator').length;
      let pos = 0;
      for (const node of nodes) {
        const open = node.type === 'folder' && this.#expanded.has(node.id);
        if (node.type !== 'separator') pos++;
        out.push({ node, level, size, pos, expanded: open, loading: open && !this.#loaded.has(node.id) });
        if (open) walk(node.id, level + 1);
      }
    };
    walk(this.#root, 1);
    return out;
  }

  insert(info) { return this.#host.insert({ parentId: this.#root, ...info }); }

  open(id, opts) { return this.#host.open(id, opts); }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() {
    this.#off();
    this.#loaded.clear();
    this.#expanded.clear();
  }
}
