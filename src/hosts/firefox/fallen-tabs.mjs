// A page that crashed right after it loaded (issue #466). Firefox writes down where a tab has been
// every 15 seconds, and after a crash it opens what was written: an empty tab, when the crash came
// first. At the moment of the crash it still knows the whole way there, so that is written down
// then, before Firefox itself deals with the crash.

const FELL = 'oop-browser-crashed';

export class FallenTabs {
  #win;
  #onFell = e => { if (e.isTrusted && e.isTopFrame) this.#writeDown(e.target); };

  constructor(win) {
    this.#win = win;
    win.addEventListener(FELL, this.#onFell, true);
  }

  #writeDown(browser) {
    const way = browser.browsingContext?.sessionHistory;
    if (!way?.count) return;
    const { SessionHistory } = this.#win.ChromeUtils.importESModule('resource://gre/modules/sessionstore/SessionHistory.sys.mjs');
    const { TabStateCache } = this.#win.ChromeUtils.importESModule('resource:///modules/sessionstore/TabStateCache.sys.mjs');
    TabStateCache.update(browser.permanentKey, { history: SessionHistory.collectFromParent(browser.currentURI?.spec, true, way) });
  }

  dispose() { this.#win.removeEventListener(FELL, this.#onFell, true); }
}
