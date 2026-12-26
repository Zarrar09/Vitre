// A tile at home shows Vitre's own background, as the window does without a split (issue #325):
// there is no page to show. Its panel has data-vt-at-home meanwhile, which firefox.css reads.

import { TILES_CHANGED } from './tiles.mjs';
import { isHome } from '../../core/tabs.mjs';

export class TileHome {
  #win; #tabs; #model; #off;

  // tabs: FirefoxTabs. model: the TabModel of the same window, which knows what a tab shows.
  constructor({ win, tabs, model }) {
    this.#win = win;
    this.#tabs = tabs;
    this.#model = model;
    this.#off = model.on('change', this.#mark);
    win.addEventListener(TILES_CHANGED, this.#mark);
    this.#mark();
  }

  #mark = () => {
    for (const tab of this.#tabs.tiles.shown) {
      const panel = this.#win.document.getElementById(tab.linkedPanel);
      panel?.toggleAttribute('data-vt-at-home', isHome(this.#model.get(this.#tabs.idOf(tab))));
    }
  };

  dispose() {
    this.#off();
    this.#win.removeEventListener(TILES_CHANGED, this.#mark);
  }
}
