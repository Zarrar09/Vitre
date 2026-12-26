// Pinned tabs in a split (issue #298). Firefox takes no pinned tab into one, so a pinned tab is
// loosened while it is there and goes back to its place among the pinned ones once it is out.

import { TabMark } from './tab-mark.mjs';

export class SplitPins {
  #gBrowser; #places;   // the mark of a loosened tab, with its place
  #offs = [];

  constructor(win) {
    this.#gBrowser = win.gBrowser;
    this.#places = new TabMark(win, 'vitre.pinnedAt');
    // After the change that told of it is done, which may be putting a loosened tab into a split.
    const settle = () => win.queueMicrotask(() => this.#settle());
    for (const type of ['SplitViewTabChange', 'SplitViewRemoved']) {
      win.addEventListener(type, settle);
      this.#offs.push(() => win.removeEventListener(type, settle));
    }
  }

  // Makes a tab one that Firefox takes into a split.
  loosen(tab) {
    if (!tab.pinned) return;
    this.#places.put(tab, this.#gBrowser.tabs.indexOf(tab));
    this.#gBrowser.unpinTab(tab);
  }

  // Pins those that are in no split any more.
  #settle() {
    for (const tab of [...this.#gBrowser.tabs]) {
      if (tab.closing || tab.splitview || !this.#places.since(tab)) continue;
      const place = Number(this.#places.detail(tab));
      this.#places.drop(tab);
      if (tab.pinned) continue;
      this.#gBrowser.pinTab(tab);
      this.#gBrowser.moveTabTo(tab, { tabIndex: Math.min(place, this.#gBrowser.pinnedTabCount - 1) });
    }
  }

  dispose() {
    for (const off of this.#offs) off();
    this.#places.dispose();
  }
}
