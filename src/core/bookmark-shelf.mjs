// What the bookmarks shelf shows (issue #117): one folder's bookmarks in a row, its folders as
// piles of their first few icons, and at most one folder open at a time, with the way back up
// from it. Only the row, the few icons on the piles and the open folder are ever read.

import { Emitter } from './emitter.mjs';
import { BookmarkTree } from './bookmarks.mjs';

export const PILE = 3;       // icons on a pile

export class ShelfModel {
  #host; #tree;
  #piles = new Map();        // folder id -> the bookmarks on its pile
  #path = [];                // the open folders, from the one on the shelf inward
  #events = new Emitter();
  #offs;

  constructor(host, { root = 'toolbar' } = {}) {
    this.#host = host;
    this.#tree = new BookmarkTree(host, { root });
    this.#offs = [
      this.#tree.on('change', () => this.#onTree()),
      host.on('change', ({ folders = [] } = {}) => { for (const id of folders) if (this.#piles.has(id)) this.#pile(id); }),
    ];
  }

  get rootId() { return this.#tree.rootId; }
  // False until the row has been read, when an empty row does not yet mean no bookmarks.
  get loaded() { return this.#tree.children(this.rootId) !== null; }
  get items() { return this.#tree.children(this.rootId) ?? []; }
  get open() { return this.#path.at(-1) ?? null; }
  get depth() { return this.#path.length; }
  get openItems() { return (this.open && this.#tree.children(this.open)) ?? []; }

  pile(id) { return this.#piles.get(id) ?? []; }
  find(id) { return this.#tree.find(id); }
  setRoot(name) { this.#path = []; return this.#tree.setRoot(name); }

  async ready() {
    await this.#tree.ready();
    await Promise.all([...this.#reading.values()]);
  }

  // Opens a folder of the shelf, or one inside the open folder. Resolves once it is read.
  async enter(id) {
    if (this.find(id)?.type !== 'folder' || this.#path.includes(id)) return;
    if (!this.openItems.some(n => n.id === id)) this.#leave(0);
    this.#path.push(id);
    await this.#tree.expand(id);
    this.#piled(this.openItems);
  }

  back() { this.#leave(this.#path.length - 1); }
  close() { this.#leave(0); }

  #leave(depth) {
    if (depth < 0 || depth >= this.#path.length) return;
    const top = this.#path[depth];
    this.#path.length = depth;
    this.#tree.collapse(top);   // and everything below it
  }

  #onTree() {
    // A folder that went away, or moved somewhere else, closes along with what was inside it.
    const gone = this.#path.findIndex(id => !this.#tree.isExpanded(id));
    if (gone !== -1) this.#path.length = gone;
    this.#piled([...this.items, ...this.openItems]);
    this.#events.emit('change', {});
  }

  #reading = new Map();

  #piled(nodes) {
    const folders = new Set(nodes.filter(n => n.type === 'folder').map(n => n.id));
    for (const id of this.#piles.keys()) if (!folders.has(id)) this.#piles.delete(id);
    for (const id of folders) if (!this.#piles.has(id)) { this.#piles.set(id, []); this.#pile(id); }
  }

  #pile(id) {
    const read = this.#host.preview(id, PILE).catch(() => []).then(nodes => {
      if (this.#reading.get(id) !== read) return;
      this.#reading.delete(id);
      if (!this.#piles.has(id)) return;
      this.#piles.set(id, nodes);
      this.#events.emit('change', {});
    });
    this.#reading.set(id, read);
  }

  // Where something put before another item of the row goes, counting the row's other items only,
  // as the host's move() does. before: null for the end. The menu and other bookmarks, which
  // close the toolbar's row, are not really in it, so nothing goes after them.
  indexBefore(before, moving = null) {
    const own = this.items.filter(n => !n.root && n.id !== moving);
    const at = own.findIndex(n => n.id === before);
    return at === -1 ? own.length : at;
  }

  move(id, before) { return this.#host.move(id, { parentId: this.rootId, index: this.indexBefore(before, id) }); }
  moveInto(id, folderId) { return this.#host.move(id, { parentId: folderId }); }

  // One bookmark dropped on another: both go into a new folder in the place of the second.
  async group(id, onto) {
    const index = this.indexBefore(onto);
    const folder = await this.#host.createFolder({ parentId: this.rootId, title: 'New folder', index });
    await this.#host.move(onto, { parentId: folder });
    await this.#host.move(id, { parentId: folder });
    return folder;
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() {
    for (const off of this.#offs) off();
    this.#tree.dispose();
    this.#piles.clear();
    this.#reading.clear();
  }
}
