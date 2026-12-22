// Picking several tabs in the sidebar, with the keys of every other list (issue #220): Ctrl adds one
// or takes it out, Shift takes all up to it, and anything else gives up what was picked. The host
// keeps what is picked, so the browser's own keys mean the same tabs.

const addKey = e => e.ctrlKey || e.metaKey;

export class TabPicks {
  #model; #tabs;

  constructor(model) {
    this.#model = model;
    this.#tabs = model.host;
  }

  get any() { return this.#model.picked().length > 0; }

  // Whether a press on a tab was one that picks. After any other the tab is gone to as usual.
  press(id, e) {
    if (!this.#tabs.pick || !(addKey(e) || e.shiftKey)) { this.clear(); return false; }
    if (e.shiftKey) this.#tabs.pickTo(id, { add: addKey(e) }); else this.toggle(id);
    return true;
  }

  toggle(id) { this.#tabs.pick?.(id, !this.#model.get(id)?.picked); }

  extend(id) { this.#tabs.pickTo?.(id); }

  // Closes a tab, and with it those it is picked with.
  close(id) { if (this.#model.get(id)?.picked) this.#tabs.closePicked(); else this.#tabs.close(id); }

  // Returns whether there was anything to give up.
  clear() {
    if (!this.any) return false;
    this.#tabs.pickNone();
    return true;
  }
}
