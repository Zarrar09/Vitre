// Up to four pages at once (issue #49), on top of Firefox's split view. Firefox keeps the tabs of
// a split together, shows their pages and brings them back after a restart, but only places two.
// Vitre places them as tiles (src/core/tiles.mjs) with a grid in firefox.css, which reads:
//
//   data-vt-tiles="2" to "4", data-vt-stacked   on the tab box while a split shows
//   --vt-tile-cols, --vt-tile-rows, --vt-tile-x, --vt-tile-y   its sizes
// The window gets a TILES_CHANGED event after the tiles were placed or sized.
//
// A split's sizes are kept with its tabs, so they come back with them.

import { SplitPins } from './split-pins.mjs';
import { MAX_TILES, tileLayout, gridTracks, moveTile } from '../../core/tiles.mjs';

export const TILES_CHANGED = 'VitreTilesChanged';

const HTML = 'http://www.w3.org/1999/xhtml';
const LAYOUT_KEY = 'vitre-tiles';
const KEY_STEP = 0.02;

export class FirefoxTiles {
  #win; #gBrowser; #box; #gaps; #pins;
  #layouts = new WeakMap();   // split view -> its layout
  #offs = [];

  constructor(win) {
    this.#win = win;
    this.#gBrowser = win.gBrowser;
    this.#box = win.document.getElementById('tabbrowser-tabbox');
    this.#pins = new SplitPins(win);
    this.#gaps = [this.#gap('x'), this.#gap('y')];
    this.#box.append(...this.#gaps);
    // Heard on the window, where Firefox has already noted which split is active.
    for (const type of ['TabSplitViewActivate', 'TabSplitViewDeactivate', 'SplitViewTabChange']) this.#on(win, type, () => this.#show());
    // After a restart a tab's saved values arrive with its page, later than the split itself.
    this.#on(win, 'SSTabRestoring', e => { if (e.target.splitview) this.#show(); });
    this.#show();
  }

  // How many fit. Without Vitre's engine patch, as when it is loaded into a stock Firefox, a
  // split view cannot lose one of three tabs, so there it stays at two.
  get most() { return this.#win.customElements.get('tab-split-view-wrapper')?.prototype.placeTabs ? MAX_TILES : 2; }

  // The tabs on screen together, in the order of their places, or none.
  get shown() { return this.#gBrowser.activeSplitView?.tabs ?? []; }

  // Puts a tab beside another. With every place taken it takes the other one's place.
  add(tab, other) {
    if (tab === other) return;
    if (other.splitview && other.splitview === tab.splitview) { this.use(other); return; }
    this.leave(other);
    for (const each of [tab, other]) this.#pins.loosen(each);
    const split = tab.splitview;
    if (!split) {
      this.#gBrowser.addTabSplitView([tab, other], { insertBefore: tab });
      this.#layouts.set(tab.splitview, tileLayout());
    } else if (split.tabs.length < this.most) {
      split.addTabs([other]);
    } else {
      this.#exchange(split, tab, other);
    }
    this.#keep(other.splitview, this.layoutOf(other.splitview));
    // The page just put there is the one to use next.
    this.use(other);
  }

  // Makes a tile the one in use. A new tab is there to type an address in, so the cursor goes
  // to its address bar, once more after the switch, during which Firefox moves the focus.
  use(tab) {
    const typeAddress = () => { if (tab.selected && tab.isEmpty) this.#win.gURLBar.focus(); };
    this.#gBrowser.addEventListener('TabSwitchDone', typeAddress, { once: true });
    this.#gBrowser.selectedTab = tab;
    typeAddress();
  }

  // Takes one tab out; the rest close up. A split of two ends.
  leave(tab) {
    const split = tab.splitview;
    if (!split) return;
    if (split.tabs.length <= 2) { split.unsplitTabs(); return; }
    if (tab.selected) this.#gBrowser.selectedTab = nextOf(split.tabs, tab);
    this.#moveOut(tab);
  }

  end(tab) { tab.splitview?.unsplitTabs(); }

  // direction: 'left', 'right', 'up' or 'down'.
  move(tab, direction) {
    const split = tab.splitview;
    if (!split) return;
    const tabs = split.tabs;
    const layout = this.layoutOf(split);
    const moved = moveTile({ count: tabs.length, index: tabs.indexOf(tab), direction, stacked: layout.stacked });
    if (!moved) return;
    if (moved.stacked !== layout.stacked) this.#keep(split, { ...layout, stacked: moved.stacked });
    this.#order(split, moved.order.map(i => tabs[i]));
    this.#show();
  }

  layoutOf(split) {
    if (!split) return tileLayout();
    if (!this.#layouts.has(split)) {
      const saved = split.tabs.map(t => this.#saved(t)).find(Boolean);
      if (!saved) return tileLayout();
      this.#layouts.set(split, tileLayout(saved));
    }
    return this.#layouts.get(split);
  }

  // Puts other in tab's place, and tab outside the split.
  #exchange(split, tab, other) {
    const order = split.tabs.map(t => (t === tab ? other : t));
    const layout = this.layoutOf(split);
    if (split.placeTabs) {
      if (tab.selected) this.#gBrowser.selectedTab = nextOf(split.tabs, tab);
      this.#moveOut(tab);
      split.addTabs([other]);
      split.placeTabs(order);
    } else {
      split.unsplitTabs();
      this.#gBrowser.addTabSplitView(order, { insertBefore: tab });
      this.#layouts.set(other.splitview, layout);
    }
  }

  #order(split, tabs) {
    if (split.placeTabs) split.placeTabs(tabs);
    else if (split.tabs[0] !== tabs[0]) split.reverseTabs();
  }

  #moveOut(tab) {
    const split = tab.splitview;
    this.#gBrowser.handleTabMove(tab, () => split.after(tab));
  }

  #saved(tab) {
    try { return JSON.parse(this.#win.SessionStore.getCustomTabValue(tab, LAYOUT_KEY) || 'null'); } catch { return null; }
  }

  #keep(split, layout) {
    if (!split) return;
    this.#layouts.set(split, layout);
    for (const tab of split.tabs) this.#win.SessionStore.setCustomTabValue(tab, LAYOUT_KEY, JSON.stringify(layout));
    this.#show();
  }

  #show() {
    const split = this.#gBrowser.activeSplitView;
    const box = this.#box;
    const tabs = split?.tabs ?? [];
    if (tabs.length < 2) {
      delete box.dataset.vtTiles;
      delete box.dataset.vtStacked;
      return;
    }
    const layout = this.layoutOf(split);
    box.dataset.vtTiles = tabs.length;
    box.toggleAttribute('data-vt-stacked', layout.stacked);
    this.#size(layout);
    // Closing a tile goes on in the one next to it, not in a tab outside the split.
    for (const tab of tabs) this.#gBrowser.setSuccessor(tab, nextOf(tabs, tab));
  }

  #size({ x, y }) {
    const style = this.#box.style;
    style.setProperty('--vt-tile-cols', gridTracks(x));
    style.setProperty('--vt-tile-rows', gridTracks(y));
    style.setProperty('--vt-tile-x', x);
    style.setProperty('--vt-tile-y', y);
    this.#gaps[0].setAttribute('aria-valuenow', Math.round(x * 100));
    this.#gaps[1].setAttribute('aria-valuenow', Math.round(y * 100));
    this.#win.dispatchEvent(new this.#win.Event(TILES_CHANGED));
  }

  // The gap between two columns ('x') or two rows ('y'): drag it, or use its arrow keys.
  // A double click makes both sides even.
  #gap(axis) {
    const gap = this.#win.document.createElementNS(HTML, 'div');
    gap.className = 'vt-tile-gap';
    gap.dataset.axis = axis;
    for (const [name, value] of Object.entries({ role: 'separator', tabindex: '0', 'aria-label': axis === 'x' ? 'Width of the tiles' : 'Height of the tiles',
      'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal', 'aria-valuemin': '15', 'aria-valuemax': '85' })) gap.setAttribute(name, value);

    const split = () => this.#gBrowser.activeSplitView;
    const set = value => this.#keep(split(), tileLayout({ ...this.layoutOf(split()), [axis]: value }));
    let drag = null, frame = 0;
    const draw = () => { frame = 0; if (drag) this.#size(drag.layout); };
    const drop = () => {
      if (!drag) return;
      const { layout } = drag;
      drag = null;
      gap.removeAttribute('data-dragging');
      this.#keep(split(), layout);
    };
    gap.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !split()) return;
      e.preventDefault();
      gap.setPointerCapture(e.pointerId);
      gap.dataset.dragging = '';
      const box = this.#gBrowser.tabpanels.getBoundingClientRect();
      drag = { layout: this.layoutOf(split()), from: axis === 'x' ? box.left : box.top, length: axis === 'x' ? box.width : box.height };
    });
    gap.addEventListener('pointermove', e => {
      if (!drag) return;
      const at = ((axis === 'x' ? e.clientX : e.clientY) - drag.from) / drag.length;
      drag.layout = tileLayout({ ...drag.layout, [axis]: at });
      frame ||= this.#win.requestAnimationFrame(draw);
    });
    gap.addEventListener('pointerup', drop);
    gap.addEventListener('lostpointercapture', drop);
    gap.addEventListener('dblclick', () => set(0.5));
    gap.addEventListener('keydown', e => {
      const step = { x: { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }, y: { ArrowUp: -KEY_STEP, ArrowDown: KEY_STEP } }[axis][e.key];
      if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      set(this.layoutOf(split())[axis] + step);
    });
    return gap;
  }

  #on(el, type, fn) {
    el.addEventListener(type, fn);
    this.#offs.push(() => el.removeEventListener(type, fn));
  }

  dispose() {
    for (const off of this.#offs) off();
    this.#pins.dispose();
    for (const gap of this.#gaps) gap.remove();
  }
}

const nextOf = (tabs, tab) => tabs[(tabs.indexOf(tab) + 1) % tabs.length];
