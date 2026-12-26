// Several tabs picked at once (issue #220). Firefox keeps them itself, as its "multiselected" tabs,
// so its own keys, extensions and the tabs it brings back mean the same ones.

import { Emitter } from '../../core/emitter.mjs';

export class FirefoxPicks {
  #win; #gBrowser;
  #any = false;
  #events = new Emitter('change');

  constructor(win) {
    this.#win = win;
    this.#gBrowser = win.gBrowser;
    win.addEventListener('TabMultiSelect', this.#changed);
  }

  // Firefox tells of it after every switch of tabs too, which most of the time has nothing to say.
  #changed = () => {
    const any = this.#gBrowser.multiSelectedTabsCount > 0;
    if (any || this.#any) this.#events.emit('change');
    this.#any = any;
  };

  has(tab) { return !!tab.multiselected; }

  // The tab in front is one of them as soon as there is another; Firefox sees to that. A split is
  // picked as a whole.
  pick(tab, on) {
    const g = this.#gBrowser;
    if (!on) for (const t of tab.splitview?.tabs ?? [tab]) g.removeFromMultiSelectedTabs(t);
    else if (tab !== g.selectedTab) {
      this.#add(g.selectedTab);
      this.#add(tab);
      g.lastMultiSelectedTab = tab;
    }
  }

  // Every tab from the last one picked to this one, and with add those from before as well.
  pickTo(tab, { add = false } = {}) {
    const g = this.#gBrowser, from = g.lastMultiSelectedTab;
    if (!add) {
      g.selectedTab = from;
      this.none();
    }
    g.addRangeToMultiSelectedTabs(from, tab);
    for (const t of g.visibleTabs) if (t.multiselected && t.splitview) this.#add(t);
  }

  #add(tab) { this.#gBrowser.addToMultiSelectedTabs(tab.splitview ?? tab); }

  none() {
    // Firefox can be holding on to them for one more press.
    this.#gBrowser.unlockClearMultiSelection();
    this.#gBrowser.clearMultiSelectedTabs();
  }

  // Together, so that one Ctrl+Shift+T has them all back. Firefox asks first when they are many.
  close() { this.#gBrowser.removeMultiSelectedTabs(); }

  // To a window of their own. They arrive there picked, where nothing may show it yet.
  toWindow(tab, options) {
    const win = this.#gBrowser.replaceTabsWithWindow(tab, options);
    win?.addEventListener('before-initial-tab-adopted', () => {
      win.gBrowser.unlockClearMultiSelection();
      win.gBrowser.clearMultiSelectedTabs();
    }, { once: true });
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { this.#win.removeEventListener('TabMultiSelect', this.#changed); }
}
