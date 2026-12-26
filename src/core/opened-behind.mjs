// Tells of tabs that were opened behind the page in front (issue #245): with Ctrl or the middle
// button on a link, by its menu, or by the page. Not of those that the last session brings back,
// which wait to be loaded, nor of one that goes into a split with the page or was in front already.

import { Emitter } from './emitter.mjs';

const SETTLE_MS = 60;     // what opens a tab may bring it to the front, or put it beside, right after

const idsOf = model => new Set(model.all().map(t => t.id));
const isBehind = tab => !!tab && !tab.active && !tab.beside && !tab.away && !tab.pinned && !tab.discarded;

export class OpenedBehind {
  #model; #stop;
  #events = new Emitter('open');
  #known;
  #ids = [];
  #timer = 0;

  constructor(model) {
    this.#model = model;
    this.#known = idsOf(model);
    this.#stop = model.on('change', ({ added, moved }) => {
      this.#ids = this.#ids.filter(id => !model.get(id)?.active);
      if (!added.length && !moved) return;
      // Those that come along with their space were there before. The event's type does not say
      // it: Firefox tells of a new tab's page before it tells of the tab.
      const fresh = added.filter(id => !this.#known.has(id));
      this.#known = idsOf(model);
      if (!fresh.length) return;
      this.#ids.push(...fresh);
      // Several at once, like all of a bookmark folder, are told together.
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.#tell(), SETTLE_MS);
    });
  }

  #tell() {
    const ids = this.#ids.filter(id => isBehind(this.#model.get(id)));
    this.#ids = [];
    if (ids.length) this.#events.emit('open', ids);
  }

  // 'open': the ids of the tabs, in the order they came.
  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { this.#stop(); clearTimeout(this.#timer); }
}
