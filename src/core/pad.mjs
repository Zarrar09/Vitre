// The pad's pages (issue #112): which there are, what is on the one that is open, its past for
// undo, and keeping all of it without being asked. There is nothing to save: what changed goes
// to the store a moment later, one file a page, and only that page's. The pad can be drawn on
// before its page was read, which takes a while when the disk is busy: that joins the page then,
// and nothing is written before it.
//
// store: a DocumentHost (src/core/host.mjs).
// 'change' says { before, after, part } when the open page holds something else, { page: true }
// when another page is open, and { page: true, first: true } when the first one was read.

import { Emitter } from './emitter.mjs';
import { pack, unpack } from './ink.mjs';

const SAVE_MS = 900;        // after the last change
const PAST = 100;           // steps that can be undone
const PAGES = 'pages';

export const PAPERS = ['plain', 'lines', 'squares', 'dots'];

export class Pad extends Emitter {
  #store; #makeId; #first;
  #ids = [];
  #at = 0;
  #paper = null;            // until one was chosen or read
  #pages = new Map();       // id -> { id, items, undo, redo }, of those that were opened
  #early = [];              // what was put on the page before it was read
  #opened = null;           // a promise, from open() on
  #ready = false;
  #dirty = new Set();       // what has to be kept: ids, and PAGES for the list of them
  #timer = 0;

  // first(): the items a new pad begins with.
  constructor({ store, makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6), first = () => [] }) {
    super('change');
    this.#store = store;
    this.#makeId = makeId;
    this.#first = first;
  }

  get items() { return this.#page?.items ?? this.#early; }
  get pageId() { return this.#ids[this.#at]; }
  get place() { return { at: this.#at, count: this.#ids.length }; }
  get paper() { return this.#paper ?? PAPERS[0]; }
  get canUndo() { return !!this.#page?.undo.length; }
  get canRedo() { return !!this.#page?.redo.length; }
  get #page() { return this.#pages.get(this.pageId); }

  open() { return this.#opened = this.#open(); }

  async #open() {
    const kept = await this.#store.read(PAGES);
    // Without the list, such as after a crash, the pages that are there are what there is.
    const ids = kept?.ids ?? (await this.#store.names()).filter(n => n.startsWith('page-')).map(n => n.slice(5));
    this.#ids = ids.length ? ids : [this.#makeId()];
    this.#at = Math.min(kept?.at ?? 0, this.#ids.length - 1);
    this.#paper ??= PAPERS.includes(kept?.paper) ? kept.paper : null;
    await this.#read(this.pageId);
    this.#ready = true;
    if (!ids.length) for (const item of this.#first()) this.add(item);
    if (this.#early.length) this.change([...this.items, ...this.#early]);
    this.emit('change', { page: true, first: true });
  }

  async #read(id) {
    if (this.#pages.has(id)) return;
    const kept = await this.#store.read(`page-${id}`);
    const items = (kept?.items ?? []).map(unpack);
    this.#pages.set(id, { id, items, undo: [], redo: [] });
    if (kept) this.#tidy(id, items);
  }

  // Pictures that were taken off a page stay as long as that can be undone, which is till the pad
  // is opened again.
  async #tidy(id, items) {
    const used = new Set(items.map(i => i.src));
    for (const name of await this.#store.names()) if (name.startsWith(`picture-${id}-`) && !used.has(name)) this.#store.remove(name);
  }

  // ---- What is on the page

  add(item) { this.change([...this.items, item]); }

  // items: all the page holds from now on. join: part of the step before, as while the eraser is
  // down, so that it is undone with it. part: the part of the sheet that looks different, from
  // one who knows it better than by the items that are not the same.
  change(items, { join = false, part = null } = {}) {
    const page = this.#page, before = this.items;
    if (items === before) return;
    if (!page) { this.#early = items; this.emit('change', { before, after: items, part }); return; }
    if (!join) page.undo.push(before);
    if (page.undo.length > PAST) page.undo.shift();
    page.redo.length = 0;
    this.#put(page, items, part);
  }

  undo() { this.#step('undo', 'redo'); }
  redo() { this.#step('redo', 'undo'); }
  #step(from, to) {
    const page = this.#page;
    if (!page?.[from].length) return;
    page[to].push(page.items);
    this.#put(page, page[from].pop());
  }

  #put(page, items, part = null) {
    const before = page.items;
    page.items = items;
    this.#keepSoon(page.id);
    this.emit('change', { before, after: items, part });
  }

  // A picture's data, kept beside the page; returns the name an item has it under.
  async addPicture(data) {
    await this.#opened;
    const name = `picture-${this.pageId}-${this.#makeId()}`;
    await this.#store.write(name, { data });
    return name;
  }
  async picture(name) { return (await this.#store.read(name))?.data ?? null; }

  setPaper(paper) {
    this.#paper = paper;
    this.#keepSoon(PAGES);
    this.emit('change', { paper: true });
  }

  // ---- Pages

  // After the last one; an empty last page is new enough.
  async newPage() {
    await this.#opened;
    await this.#read(this.#ids.at(-1));
    if (this.#pages.get(this.#ids.at(-1)).items.length) this.#ids.push(this.#makeId());
    await this.go(this.#ids.length - 1);
  }

  async go(at) {
    if (at < 0 || at >= this.#ids.length || at === this.#at) return;
    await this.#read(this.#ids[at]);
    this.#at = at;
    this.#keepSoon(PAGES);
    this.emit('change', { page: true });
  }

  // The open page goes for good, once the one that takes its place is there. The last one left is
  // only emptied.
  async removePage() {
    const id = this.pageId, next = this.#ids[this.#at + 1] ?? this.#ids[this.#at - 1] ?? this.#makeId();
    await this.#read(next);
    this.#pages.delete(id);
    this.#dirty.delete(id);
    this.#ids = this.#ids.filter(other => other !== id);
    if (!this.#ids.length) this.#ids.push(next);
    this.#at = this.#ids.indexOf(next);
    this.#keepSoon(PAGES);
    this.emit('change', { page: true });
    for (const name of await this.#store.names()) if (name === `page-${id}` || name.startsWith(`picture-${id}-`)) await this.#store.remove(name);
  }

  // ---- Keeping it

  #keepSoon(what) {
    this.#dirty.add(what);
    if (what !== PAGES) this.#dirty.add(PAGES);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), SAVE_MS);
  }

  // Now, as when the pad closes. The writes are asked for before this returns, but for a pad that
  // is still being read.
  flush() {
    clearTimeout(this.#timer);
    if (!this.#ready) return Promise.resolve(this.#opened).then(() => (this.#ready ? this.flush() : null));
    const writes = [...this.#dirty].map(what => (what === PAGES
      ? this.#store.write(PAGES, { ids: this.#ids, at: this.#at, paper: this.paper })
      : this.#store.write(`page-${what}`, { items: this.#pages.get(what).items.map(pack) })));
    this.#dirty.clear();
    return Promise.all(writes);
  }
}
