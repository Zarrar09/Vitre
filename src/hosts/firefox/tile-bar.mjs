// The address bar belongs to the tile in use, so in a split window it comes in over that one
// (issue #49). This measures the tile for firefox.css:
//
//   data-vt-split                                            on the root, while a split shows
//   --vt-tile-left, -top, -width, -height, -below            on the bar: the tile, and the room under it

import { TILES_CHANGED } from './tiles.mjs';

const MOVES = ['TabSelect', 'TabSplitViewActivate', 'TabSplitViewDeactivate', 'SplitViewTabChange', TILES_CHANGED];
const SIDES = ['left', 'top', 'width', 'height', 'below'];

export class TileBar {
  #win; #tiles; #root; #bar; #box; #seen;

  // tiles: FirefoxTiles.
  constructor({ win, tiles }) {
    this.#win = win;
    this.#tiles = tiles;
    this.#root = win.document.documentElement;
    this.#bar = win.document.getElementById('urlbar-container');
    this.#box = win.document.getElementById('tabbrowser-tabbox');
    this.#seen = new win.ResizeObserver(() => this.#settle());
    this.#seen.observe(win.gBrowser.tabpanels);
    for (const type of MOVES) win.addEventListener(type, this.#measure);
  }

  // The pages slide when the sidebar opens, and are only in place once that is done.
  async #settle() {
    this.#measure();
    if (!this.#split) return;
    await Promise.allSettled(this.#box.getAnimations().map(a => a.finished));
    this.#measure();
  }

  get #split() { return this.#tiles.shown.length > 1; }

  #measure = () => {
    this.#root.toggleAttribute('data-vt-split', this.#split);
    if (!this.#split) return;
    const panel = this.#win.document.getElementById(this.#win.gBrowser.selectedTab.linkedPanel);
    const box = panel.getBoundingClientRect();
    const values = { left: box.left, top: box.top, width: box.width, height: box.height, below: this.#win.innerHeight - box.bottom };
    for (const side of SIDES) this.#bar.style.setProperty(`--vt-tile-${side}`, `${Math.round(values[side])}px`);
  };

  dispose() {
    this.#seen.disconnect();
    for (const type of MOVES) this.#win.removeEventListener(type, this.#measure);
  }
}
