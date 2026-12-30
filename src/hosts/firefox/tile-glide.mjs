// The pages of a split glide to their new places when they are moved, when one joins and when one
// leaves (issue #303). Sizing them by the gap follows the pointer, and going to another tab is a
// switch, so neither has any of this.

import { TILES_CHANGED } from './tiles.mjs';
import { tileAreas, tileShift } from '../../core/tiles.mjs';

const CHANGES = ['TabSelect', 'TabSplitViewActivate', 'TabSplitViewDeactivate', 'SplitViewTabChange', TILES_CHANGED];
const COMES_IN = [{ opacity: 0, scale: '0.94' }, { opacity: 1, scale: '1' }];
const GLIDING = 'data-vt-gliding';

export class TileGlide {
  #win; #tiles; #motion; #frame = 0; #run = null;
  #seen = { order: '', areas: new Map() };   // what was on screen: tab -> its area

  // tiles: FirefoxTiles. motion: Motion, or one behind a switch of its own.
  constructor({ win, tiles, motion }) {
    this.#win = win;
    this.#tiles = tiles;
    this.#motion = motion;
    for (const type of CHANGES) win.addEventListener(type, this.#changed);
    this.#seen = this.#look();
  }

  // One move of a tile is several events. They are looked at together, before the next frame.
  #changed = () => { this.#frame ||= this.#win.requestAnimationFrame(() => { this.#frame = 0; this.#glide(); }); };

  #look() {
    const { shown } = this.#tiles, tabs = shown.length > 1 ? shown : [this.#win.gBrowser.selectedTab];
    const layout = this.#tiles.layoutOf(shown.length > 1 ? tabs[0].splitview : null), areas = tileAreas(tabs.length, layout);
    return { order: [layout.stacked, ...tabs.map(tab => tab.linkedPanel)].join(), areas: new Map(tabs.map((tab, i) => [tab, areas[i]])) };
  }

  #glide() {
    const before = this.#seen, now = this.#seen = this.#look();
    if (now.order === before.order || this.#motion.effective !== 'full') return;
    if (![...now.areas.keys()].some(tab => before.areas.has(tab))) return;     // other pages altogether
    const { gBrowser, document } = this.#win, room = gBrowser.tabpanels.getBoundingClientRect(), moves = [];
    for (const [tab, area] of now.areas) {
      const panel = document.getElementById(tab.linkedPanel), page = panel?.querySelector('.browserContainer'), from = before.areas.get(tab);
      if (!page) continue;
      if (!from) { this.#motion.play(page, COMES_IN, { spring: 'glide' }); continue; }
      const { x, y, scale } = tileShift(from, area);
      if (!x && !y && scale === 1) continue;
      moves.push(this.#motion.play(page, [{ translate: `${x * room.width}px ${y * room.height}px`, scale: String(scale) }, { translate: '0px 0px', scale: '1' }], { spring: 'glide' }));
    }
    this.#letOut(moves);
  }

  // Firefox cuts each page off at the edge of its place, but for the one in use. On its way there a
  // page is still outside, so meanwhile none is cut and the one in use is on top (firefox.css).
  async #letOut(moves) {
    const { tabpanels } = this.#win.gBrowser, run = this.#run = {};
    tabpanels.toggleAttribute(GLIDING, true);
    await Promise.allSettled(moves.map(move => move?.finished));
    if (this.#run === run) tabpanels.removeAttribute(GLIDING);
  }

  dispose() {
    this.#win.cancelAnimationFrame(this.#frame);
    for (const type of CHANGES) this.#win.removeEventListener(type, this.#changed);
  }
}
