// The two small pages that the tour shows splitting and pinning with (issue #328), in ui/pages. They
// open when a chapter needs them and are closed again, without a trace among the closed tabs. One
// that somebody went on from is theirs, and stays. The sun on Day hums a tune, for the notch to turn
// down (issue #354).

const urlOf = name => new URL(`../pages/${name}.html`, import.meta.url).href;

export class TourPages {
  #tabs; #model; #win;
  #before;             // the tab that was in front
  #ids = new Map();    // name -> id of its tab
  #channel = null;     // to the page Day
  #sun = null;         // where it is and whether it hums, as it last said

  // tabs: the host's.
  constructor({ tabs, model, win }) {
    this.#tabs = tabs;
    this.#model = model;
    this.#win = win;
    this.#before = model.active()?.id ?? null;
  }

  idOf(name) { return this.#isStill(name) ? this.#ids.get(name) : null; }

  // Puts one in front, opened if it is not there, and gives its id.
  show(name) {
    const there = this.idOf(name);
    if (there) { this.#tabs.activate(there); return there; }
    const id = this.#tabs.open({ url: urlOf(name) });
    this.#ids.set(name, id);
    return id;
  }

  // Puts one in front unless one of the two is there already. Whoever tried something out may have gone
  // to another tab by then (issue #390).
  keep(name) { if (![...this.#ids.keys()].some(own => this.idOf(own) === this.#model.active()?.id)) this.show(name); }

  // Has one there, behind what is in front.
  ready(name) { if (!this.idOf(name)) this.#ids.set(name, this.#tabs.open({ url: urlOf(name), background: true })); }

  // Goes back to where it all began, with the pages still there.
  leave() { if (this.#model.get(this.#before)) this.#tabs.activate(this.#before); }

  // ---- The sun

  hum(on) { this.#tell(on ? 'hum' : 'hush'); }
  get hums() { return !!this.#sun?.hums; }

  // Its place in this window, or null while the page has not said. It says so each time it is asked,
  // and was asked the time before.
  get sun() {
    this.#tell('where');
    if (!this.#sun) return null;
    const { x, y, size, perPixel } = this.#sun, own = perPixel / this.#win.devicePixelRatio;
    return { x: x * own - this.#win.mozInnerScreenX, y: y * own - this.#win.mozInnerScreenY, w: size * own, h: size * own, r: size };
  }

  #tell(what) {
    if (!this.#channel) {
      this.#channel = new BroadcastChannel('vitre-tour');
      this.#channel.addEventListener('message', ({ data }) => { if (data.sun) this.#sun = data.sun; });
    }
    this.#channel.postMessage(what);
  }

  // ---- The end

  close() {
    this.#channel?.close();
    this.#channel = this.#sun = null;
    const ours = [...this.#ids.keys()].map(name => this.idOf(name)).filter(Boolean);
    this.#ids.clear();
    if (ours.includes(this.#model.active()?.id)) {
      if (this.#model.get(this.#before)) this.#tabs.activate(this.#before); else this.#tabs.open();
    }
    for (const id of ours) this.#tabs.close(id, { forget: true });
  }

  #isStill(name) {
    const tab = this.#model.get(this.#ids.get(name));
    return !!tab && (tab.loading || tab.url === urlOf(name));
  }
}
