import { Emitter } from '../../core/emitter.mjs';
import { pageIcon } from './icons.mjs';

const LISTED = 15;   // of a tab's pages, at most

// Back, forward, reload and home for the selected tab, through Firefox's own commands so
// they behave exactly like the toolbar buttons. Firefox keeps the disabled state of its
// Back and Forward commands in step with the selected tab, so watching those two is
// enough to know when to look again.
export class FirefoxNav {
  #win;
  #events = new Emitter('change');
  #observer = null;

  constructor(win) {
    this.#win = win;
    const commands = ['Browser:Back', 'Browser:Forward'].map(id => win.document.getElementById(id)).filter(Boolean);
    if (commands.length && win.MutationObserver) {
      this.#observer = new win.MutationObserver(() => this.#events.emit('change'));
      for (const el of commands) this.#observer.observe(el, { attributes: true, attributeFilter: ['disabled'] });
    }
  }

  back(e) { this.#win.BrowserCommands.back(e); }
  forward(e) { this.#win.BrowserCommands.forward(e); }
  reload(e) { if (e) this.#win.BrowserCommands.reloadOrDuplicate(e); else this.#win.BrowserCommands.reload(); }
  home(e) { this.#win.BrowserCommands.home(e); }

  // A page that went on to another by itself is left out: Back passes over it too.
  pages() {
    const { selectedBrowser } = this.#win.gBrowser, history = selectedBrowser.browsingContext?.sessionHistory;
    const count = history?.count ?? 0, here = history?.index ?? 0;
    const start = Math.max(0, Math.min(here - Math.floor(LISTED / 2), count - LISTED)), end = Math.min(count, start + LISTED);
    const passesOver = this.#win.BrowserUtils.navigationRequireUserInteraction;
    const pages = [];
    for (let at = end - 1; at >= start; at--) {
      const { title, URI: { spec: url }, hasUserInteraction } = history.getEntryAtIndex(at);
      if (passesOver && hasUserInteraction === false && at !== here && at !== end - 1) continue;
      pages.push({ step: at - here, title, url, icon: pageIcon(url) });
    }
    return pages;
  }

  go(step, e) {
    const { gBrowser, BrowserUtils } = this.#win;
    const where = BrowserUtils.whereToOpenLink(e, false, true);
    if (where === 'current') gBrowser.gotoIndex(gBrowser.selectedBrowser.browsingContext.sessionHistory.index + step);
    else this.#win.duplicateTabIn(gBrowser.selectedTab, where, step);
  }

  state() {
    const gBrowser = this.#win.gBrowser;
    return { canGoBack: !!gBrowser?.canGoBack, canGoForward: !!gBrowser?.canGoForward };
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { this.#observer?.disconnect(); }
}
