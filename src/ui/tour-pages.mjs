// The two small pages that the first start shows splitting and pinning with (issue #328), in
// ui/pages. They open when a step needs them and are closed again, without a trace among the
// closed tabs. One that somebody went on from is theirs, and stays.

const urlOf = name => new URL(`./pages/${name}.html`, import.meta.url).href;

export class TourPages {
  #tabs; #model;
  #before;             // the tab that was in front
  #ids = new Map();    // name -> id of its tab

  // tabs: the host's.
  constructor({ tabs, model }) {
    this.#tabs = tabs;
    this.#model = model;
    this.#before = model.active()?.id ?? null;
  }

  // Puts one in front, opened if it is not there, and gives its id.
  show(name) {
    let id = this.#ids.get(name);
    if (id && this.#model.get(id)) { this.#tabs.activate(id); return id; }
    id = this.#tabs.open({ url: urlOf(name) });
    this.#ids.set(name, id);
    return id;
  }

  close() {
    const ours = [...this.#ids].filter(([name, id]) => this.#isStill(name, id)).map(([, id]) => id);
    this.#ids.clear();
    if (ours.includes(this.#model.active()?.id)) {
      if (this.#model.get(this.#before)) this.#tabs.activate(this.#before); else this.#tabs.open();
    }
    for (const id of ours) this.#tabs.close(id, { forget: true });
  }

  #isStill(name, id) {
    const tab = this.#model.get(id);
    return !!tab && (tab.loading || tab.url === urlOf(name));
  }
}
