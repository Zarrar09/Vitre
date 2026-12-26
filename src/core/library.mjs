// The lists of the library (issue #158): the pages that were visited, the tabs that were closed and
// the files that were downloaded. They are read a part at a time, newest first, and say 'change'
// when what they hold does. All have:
//   days            what they hold, by day (days.mjs)
//   query, ended    what is searched for, and whether there is nothing more to read
//   search(query)   starts again with what matches; '' is everything
//   more()          reads the next part
//   remove(item)    takes one out, for good
//   isEmpty         whether there is nothing to show

import { Emitter } from './emitter.mjs';
import { byDay, dayStart, nextDay } from './days.mjs';
import { fitsDownload, isUnderWay } from './downloads.mjs';
import { hasWords } from './words.mjs';

const PART = 30;   // rows read and drawn at once: more take longer than a frame

class LibraryList extends Emitter {
  #days = [];
  query = '';
  ended = false;

  constructor({ now }) {
    super('change', 'move');
    this.now = now;
  }

  get days() { return this.#days; }
  get isEmpty() { return !this.#days.length; }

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

const LANDED_MS = 1800;     // a file that just came in stays among those on their way, to be seen
const TICK_MS = 1000;       // while one is on its way: time goes on also when no byte comes

// The files that were downloaded, and before them those on their way (issue #363). The browser's
// list is short enough to read whole, so a part is only how much of it shows.
//   under    those on their way and those that came in a moment ago, newest first. They say 'move'
//            as they get further, which is often, and 'change' when it is about which ones
//   kind     only files of that kind (downloads.mjs), or null; set by only()
export class DownloadList extends LibraryList {
  #downloads;
  #part; #shown;
  #files = [];             // what was read last, those on their way too
  #landed = new Map();     // id of one that just came in -> its timer
  #order = [];             // ids of those under, so that none changes places with another
  #asked = 0;
  #reading = false;
  #offs = [];
  #tick = null;
  under = [];
  kind = null;

  get isEmpty() { return super.isEmpty && !this.under.length; }

  // downloads: a DownloadHost (src/core/host.mjs). part: how many are read at once.
  constructor({ downloads, now = Date.now, part = PART }) {
    super({ now });
    this.#downloads = downloads;
    this.#part = this.#shown = part;
  }

  // Follows the browser's list from the first search until stop().
  search(query = '') {
    this.query = query.trim();
    this.#shown = this.#part;
    if (!this.#offs.length) this.#offs = [this.#downloads.on('list', () => this.#read()), this.#downloads.on('move', () => this.#move())];
    return this.#read({ check: true });
  }

  only(kind) {
    this.kind = kind;
    return this.search(this.query);
  }

  more() {
    if (this.ended) return Promise.resolve();
    this.#shown += this.#part;
    return this.#read({ check: true });
  }

  stop() {
    for (const off of this.#offs) off();
    this.#offs = [];
    clearInterval(this.#tick);
    this.#tick = null;
    for (const timer of this.#landed.values()) clearTimeout(timer);
    this.#landed.clear();
    this.under = [];
  }

  // check: looks whether each file is still there.
  async #read({ check = false } = {}) {
    const asked = ++this.#asked, { query, kind } = this;
    this.#reading = true;
    let files;
    try {
      files = await this.#downloads.recent(this.#shown, { check, query, kind });
    } finally { if (asked === this.#asked) this.#reading = false; }
    if (asked !== this.#asked || !this.#offs.length) return;
    this.ended = files.length < this.#shown;
    this.#files = files;
    this.#sort();
  }

  // Who is on the way, and who is over, by day.
  #sort() {
    const coming = new Set(this.#downloads.underWay().map(d => d.id));
    for (const { id, state } of this.under) {
      if (state === 'running' && !coming.has(id) && this.#files.find(d => d.id === id)?.state === 'done') {
        this.#landed.set(id, setTimeout(() => { this.#landed.delete(id); this.#sort(); }, LANDED_MS));
      }
    }
    this.#look();
    const ids = new Set(this.under.map(d => d.id));
    this.show(this.#files.filter(d => !ids.has(d.id) && !isUnderWay(d)));
  }

  #look() {
    const { query, kind } = this;
    const coming = this.#downloads.underWay().filter(d => fitsDownload(d, { query, kind }));
    const all = [...coming, ...this.#files.filter(d => this.#landed.has(d.id) && !coming.some(({ id }) => id === d.id))];
    this.#order = [...all.map(d => d.id).filter(id => !this.#order.includes(id)), ...this.#order.filter(id => all.some(d => d.id === id))];
    this.under = this.#order.map(id => all.find(d => d.id === id));
    this.#keepTime(coming.some(d => d.state === 'running'));
  }

  // Not while the list is read again: whoever is gone from those on their way is in there.
  #move() {
    if (this.#reading) return;
    this.#look();
    this.emit('move');
  }

  #keepTime(on) {
    if (on === !!this.#tick) return;
    clearInterval(this.#tick);
    this.#tick = on ? setInterval(() => this.#move(), TICK_MS) : null;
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

// Whether something that was closed matches what is typed: every word in one of its pages.
export const matchesClosed = ({ pages }, query) => pages.some(({ title, url }) => hasWords(`${title} ${url}`, query));
