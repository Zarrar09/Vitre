// How far the page in front is zoomed (issue #216), and back to the usual size. Firefox zooms, and
// remembers it for each site; this only follows. A zoom it applies because it remembered it is
// told apart from one a person just made: Firefox says when it is done applying the first kind,
// and whatever changes on the same page after that is the second.

import { Emitter } from '../../core/emitter.mjs';

const APPLIED = 'browser-fullZoom:location-change';
const CHANGES = ['FullZoomChange', 'TextZoomChange'];
const percent = zoom => Math.round(zoom * 100);

export class FirefoxZoom {
  #win; #usual;
  #events = new Emitter('change');
  #applied = new WeakMap();   // a tab's browser -> the address whose zoom is in place
  #state = { percent: 100, zoomed: false };

  // usual(): resolves to the zoom of pages nobody zoomed, which is a setting.
  constructor(win, { usual }) {
    this.#win = win;
    this.#usual = usual;
    for (const type of CHANGES) win.addEventListener(type, this.#changed);
    win.Services.obs.addObserver(this.#settled, APPLIED);
  }

  get #browser() { return this.#win.gBrowser.selectedBrowser; }

  #changed = () => {
    const browser = this.#browser;
    this.#read(this.#applied.get(browser) === browser.currentURI.spec);
  };

  #settled = browser => {
    if (!browser.currentURI) return;
    this.#applied.set(browser, browser.currentURI.spec);
    if (browser === this.#browser) this.#read(false);
  };

  async #read(byHand) {
    const browser = this.#browser, usual = percent(await this.#usual());
    if (browser !== this.#browser) return;
    // Vitre's start page is drawn over an empty page, and zooming that one changes nothing.
    const now = browser.currentURI.spec === 'about:blank' ? usual : percent(this.#win.ZoomManager.getZoomForBrowser(browser));
    const was = this.#state;
    this.#state = { percent: now, zoomed: now !== usual };
    if (now !== was.percent || this.#state.zoomed !== was.zoomed) this.#events.emit('change', { byHand });
  }

  state() { return this.#state; }
  reset() { this.#win.FullZoom.reset(); }
  on(type, fn) { return this.#events.on(type, fn); }

  dispose() {
    for (const type of CHANGES) this.#win.removeEventListener(type, this.#changed);
    this.#win.Services.obs.removeObserver(this.#settled, APPLIED);
  }
}
