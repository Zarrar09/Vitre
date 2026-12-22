// The lists of the library (issue #158): the pages that were visited, the tabs that were closed and
// the files that were downloaded. They are read a part at a time, newest first, and say 'change'
// when what they hold does. All have:
//   days            what they hold, by day (days.mjs)
//   query, ended    what is searched for, and whether there is nothing more to read
//   search(query)   starts again with what matches; '' is everything
//   more()          reads the next part
//   remove(item)    takes one out, for good

import { Emitter } from './emitter.mjs';
import { byDay, dayStart, nextDay } from './days.mjs';
import { siteOf } from './address.mjs';

const PART = 30;   // rows read and drawn at once: more take longer than a frame

class LibraryList extends Emitter {
  #days = [];
  query = '';
  ended = false;

  constructor({ now }) {
    super('change');
    this.now = now;
  }

  get days() { return this.#days; }

  show(items) {
    this.#days = byDay(items, this.now());
    this.emit('change');
  }
}

// A page takes one row in a day, at the time it was last visited, however often that was.
export class HistoryList extends LibraryList {
  #history;
  #items = [];
  #seen = new Set();       // the day and address of each item
  #before = null;          // where the next part starts
  #turn = 0;               // of the search, so that a slow one cannot follow a newer
  #reading = null;
  #removing = Promise.resolve();   // nothing is read before what is on its way out is gone

  // history: a HistoryHost (src/core/host.mjs).
  constructor({ history, now = Date.now }) {
    super({ now });
    this.#history = history;
  }

  // What was there stays until the first part of the new is in.
  search(query = '') {
    this.query = query.trim();
    this.ended = false;
    this.#turn++;
    this.#seen.clear();
    this.#before = this.#reading = null;
    return this.more({ afresh: true });
  }

  more({ afresh = false } = {}) {
    if (this.ended) return Promise.resolve();
    return this.#reading ??= this.#read(this.#turn, afresh);
  }

  async #read(turn, afresh) {
    try {
      await this.#removing;
      if (turn === this.#turn) await this.#readPart(turn, afresh);
    } finally { if (turn === this.#turn) this.#reading = null; }
  }

  async #readPart(turn, afresh) {
    const found = [];
    while (!found.length && !this.ended) {
      const { items, next } = await this.#history.visits({ query: this.query, before: this.#before, limit: PART });
      if (turn !== this.#turn) return;
      this.#before = next;
      this.ended = next === null;
      for (const item of items) {
        const id = `${dayStart(item.time)} ${item.url}`;
        if (this.#seen.has(id)) continue;
        this.#seen.add(id);
        found.push({ ...item, id });
      }
    }
    this.#keep(afresh ? found : [...this.#items, ...found]);
  }

  #keep(items) { this.show(this.#items = items); }

  // The page goes, with every visit to it.
  remove({ url }) { return this.#removed(this.#history.remove(url), item => item.url === url); }
  removeSite({ url }) {
    const site = new URL(url).hostname;
    return this.#removed(this.#history.removeSite(site), item => new URL(item.url).hostname === site);
  }
  removeDay({ start }) { return this.#removeBetween(start, nextDay(start)); }
  // Read again after it: a page seen in that time may have been there earlier in the day too.
  async removeSince(from) {
    await this.#removeBetween(from, Infinity);
    await this.search(this.query);
  }
  #removeBetween(from, to) { return this.#removed(this.#history.removeBetween(from, to), item => item.time >= from && item.time < to); }

  // Taken off the list at once; read again if the browser could not remove them.
  async #removed(done, gone) {
    const drop = () => this.#keep(this.#items.filter(item => !gone(item)));
    const turn = this.#turn, reading = this.#reading;
    this.#removing = Promise.allSettled([this.#removing, done]);
    drop();
    try {
      await done;
      await reading;            // it may still have found some of them
      if (reading && turn === this.#turn) drop();
      if (!this.#items.length) await this.more();
    } catch { await this.search(this.query); }
  }
}

// The browser's list is short enough to read whole, so a part is only how much of it shows.
export class DownloadList extends LibraryList {
  #downloads;
  #shown = PART;
  #asked = 0;
  #off = null;

  // downloads: a DownloadHost (src/core/host.mjs).
  constructor({ downloads, now = Date.now }) {
    super({ now });
    this.#downloads = downloads;
  }

  // Follows the browser's list from the first search until stop().
  search(query = '') {
    this.query = query.trim();
    this.#shown = PART;
    this.#off ??= this.#downloads.on('list', () => this.#read());
    return this.#read({ check: true });
  }

  more() {
    if (this.ended) return Promise.resolve();
    this.#shown += PART;
    return this.#read({ check: true });
  }

  stop() { this.#off?.(); this.#off = null; }

  // check: looks whether each file is still there.
  async #read({ check = false } = {}) {
    const asked = ++this.#asked;
    const files = await this.#downloads.recent(this.#shown, { check, query: this.query });
    if (asked !== this.#asked || !this.#off) return;
    this.ended = files.length < this.#shown;
    this.show(files);
  }

  // Only from the list: the file stays where it is.
  async remove({ id }) { await this.#downloads.remove(id); await this.#read(); }
  async clear() { await this.#downloads.clear(); await this.#read(); }
}

// The tabs and windows that were closed (issue #231). There are few, and all are at hand.
export class ClosedTabList extends LibraryList {
  #closed;
  #off = null;
  ended = true;

  // closed: a ClosedTabHost (src/core/host.mjs).
  constructor({ closed, now = Date.now }) {
    super({ now });
    this.#closed = closed;
  }

  // Follows what is closed from the first search until stop().
  async search(query = '') {
    this.query = query.trim();
    this.#off ??= this.#closed.on('change', () => this.#read());
    this.#read();
  }

  async more() {}
  stop() { this.#off?.(); this.#off = null; }
  #read() { this.show(this.#closed.recent().filter(item => matchesClosed(item, this.query))); }

  remove({ id }) { this.#closed.forget(id); }
  clear() { this.#closed.forgetAll(); }
}

const hasWords = (text, query) => query.toLowerCase().split(/\s+/).every(word => text.toLowerCase().includes(word));

// Whether a download matches what is typed: every word in its name or its site.
export const matchesDownload = ({ name, url }, query) => hasWords(`${name} ${siteOf(url)}`, query);

// And whether something that was closed does: every word in one of its pages.
export const matchesClosed = ({ pages }, query) => pages.some(({ title, url }) => hasWords(`${title} ${url}`, query));
