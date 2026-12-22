// What the bookmark panel shows (issue #117): the bookmarks of one folder at a time, with the
// folders among them as piles of their first few icons, and the way back up. Only the folders
// on the way to the one shown, and the few icons on the piles, are ever read.

import { Emitter } from './emitter.mjs';
import { BookmarkTree } from './bookmarks.mjs';

export const PILE = 4;       // icons on a pile

// Where x, y falls among boxes laid out in reading order: on one of them, which is its middle
// half, or in the gap before it. Past the last one, at is the number of boxes.
export function dropSpot(boxes, x, y) {
  for (const [at, b] of boxes.entries()) {
    if (y > b.bottom) continue;
    const edge = (b.right - b.left) / 4;
    if (y < b.top || x < b.left + edge) return { at, on: false };
    if (x <= b.right - edge) return { at, on: true };
  }
  return { at: boxes.length, on: false };
}

export class BookmarkFolders {
  #host; #tree;
  #piles = new Map();        // folder id -> the bookmarks on its pile
  #path = [];                // the open folders, from the one in the root inward
  #events = new Emitter('change');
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
  // False until the root has been read, when an empty one does not yet mean no bookmarks.
  get loaded() { return this.#tree.children(this.rootId) !== null; }
  get items() { return this.#tree.children(this.rootId) ?? []; }
  get open() { return this.#path.at(-1) ?? null; }
  get depth() { return this.#path.length; }
  // The folder on show, what is in it, whether that has been read, and the folder around it.
  get folder() { return this.open ?? this.rootId; }
  get shown() { return this.#tree.children(this.folder) ?? []; }
  get shownLoaded() { return this.#tree.children(this.folder) !== null; }
  get parent() { return this.open ? this.#path.at(-2) ?? this.rootId : null; }
  get openItems() { return (this.open && this.#tree.children(this.open)) ?? []; }

  // The bookmarks on a folder's pile, or null while they are not known.
  pile(id) { return this.#piles.get(id) ?? null; }
  find(id) { return this.#tree.find(id); }
  setRoot(name) { this.#path = []; return this.#tree.setRoot(name); }

  async ready() {
    await this.#tree.ready();
    await Promise.all([...this.#reading.values()]);
  }

  // Opens a folder of the root, or one inside the open folder. Resolves once it is read.
  async enter(id) {
    if (this.find(id)?.type !== 'folder' || this.#path.includes(id)) return;
    if (!this.openItems.some(n => n.id === id)) this.#leave(0);
    this.#path.push(id);
    await this.#tree.expand(id);
    this.#piled();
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
    this.#piled();
    this.#events.emit('change', {});
  }

  #reading = new Map();      // folder id -> its pile being read
  #again = new Set();        // those that changed since

  // Reads the pile of each folder now on show, and lets go of the others.
  #piled() {
    const folders = new Set([...this.items, ...this.openItems].filter(n => n.type === 'folder').map(n => n.id));
    for (const id of this.#piles.keys()) if (!folders.has(id)) this.#piles.delete(id);
    for (const id of folders) if (!this.#piles.has(id)) { this.#piles.set(id, null); this.#pile(id); }
  }

  #pile(id) {
    if (this.#reading.has(id)) { this.#again.add(id); return; }
    const read = this.#host.preview(id, PILE).catch(() => []).then(nodes => {
      this.#reading.delete(id);
      const again = this.#again.delete(id);
      if (!this.#piles.has(id)) return;
      this.#piles.set(id, nodes);
      this.#events.emit('change', {});
      if (again) this.#pile(id);
    });
    this.#reading.set(id, read);
  }

  // Where something put before another item goes, counting the other items only, as the host's
  // move() does. before: null for the end. The menu and other bookmarks, which follow in the
  // toolbar's folder, are not really in it, so nothing goes after them.
  indexBefore(before, moving = null, folder = this.folder) {
    const own = (this.#tree.children(folder) ?? []).filter(n => !n.root && n.id !== moving);
    const at = own.findIndex(n => n.id === before);
    return at === -1 ? own.length : at;
  }

  // Moves something within the folder on show.
  move(id, before, folder = this.folder) { return this.#host.move(id, { parentId: folder, index: this.indexBefore(before, id, folder) }); }
  moveInto(id, folderId) { return this.#host.move(id, { parentId: folderId }); }

  // One bookmark dropped on another: both go into a new folder in the place of the second.
  async group(id, onto, parentId = this.folder) {
    const index = this.indexBefore(onto, null, parentId);
    const folder = await this.#host.createFolder({ parentId, title: 'New folder', index });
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
