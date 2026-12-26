// The tile under the pointer is the one in use (issue #49), as in a tiling desktop: typing,
// shortcuts and the address bar go to it without a click first.
//
// It waits a moment, so crossing a tile on the way to the sidebar or the notch does not take it,
// and leaves things as they are while something is being typed in the browser itself, a button is
// held, or a menu is open.

const REST_MS = 90;

export class TileFocus {
  #win; #tiles; #enabled; #timer = null; #waiting = null; #last = { x: -1, y: -1 };

  // tiles: FirefoxTiles. enabled(): the setting.
  constructor({ win, tiles, enabled }) {
    this.#win = win;
    this.#tiles = tiles;
    this.#enabled = enabled;
    win.addEventListener('pointermove', this.#onMove, true);
  }

  #onMove = e => {
    const tabs = this.#tiles.shown;
    if (tabs.length < 2) return;
    // Firefox also reports a move when the page under a still pointer changes.
    if (e.screenX === this.#last.x && e.screenY === this.#last.y) return;
    this.#last = { x: e.screenX, y: e.screenY };
    const panel = this.#inWindow(e.target)?.closest?.('.split-view-panel-active');
    const tab = panel && !e.buttons ? tabs.find(t => t.linkedPanel === panel.id) : null;
    if (tab === this.#waiting) return;
    this.#forget();
    if (!tab || tab.selected || !this.#enabled()) return;
    this.#waiting = tab;
    this.#timer = this.#win.setTimeout(() => this.#take(tab), REST_MS);
  };

  // Home and the browser's own pages are in this process, where the move is heard inside their
  // document (issue #326). What holds that document is in the window.
  #inWindow(target) {
    const doc = target.ownerDocument ?? target;
    return doc === this.#win.document ? target : doc.defaultView?.browsingContext.top.embedderElement;
  }

  #take(tab) {
    this.#forget();
    if (tab.closing || tab.selected || !this.#tiles.shown.includes(tab) || this.#busy()) return;
    this.#tiles.use(tab);
  }

  #forget() {
    this.#win.clearTimeout(this.#timer);
    this.#timer = this.#waiting = null;
  }

  #busy() {
    const doc = this.#win.document;
    const field = doc.activeElement?.closest?.('input, textarea');
    // A new tab has the address bar focused from the start; only text in it counts.
    const untouched = field?.id === 'urlbar-input' && !this.#win.gBrowser.userTypedValue;
    if (field && !untouched) return true;
    return [...doc.querySelectorAll('panel, menupopup')].some(p => p.state === 'open');
  }

  dispose() {
    this.#forget();
    this.#win.removeEventListener('pointermove', this.#onMove, true);
  }
}
