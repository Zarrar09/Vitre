// What extensions wait for (issue #279). Firefox says it only on its menu button, which Vitre
// does not show: an update that asks for a new permission, an extension that another program has
// added, and those that were brought over from another browser.

import { Emitter } from '../../core/emitter.mjs';

const IMPORTED = 'imported';

// An icon that would have to be fetched first is left out.
const ownIcon = url => (/^https?:/.test(url ?? '') ? '' : url ?? '');

export class FirefoxExtensionAsks {
  #win;
  #events = new Emitter('change');
  #known = new Set();
  #off = null;
  #gone = false;

  constructor(win) {
    this.#win = win;
    // Firefox reads its own part for this once the window is there, and so can wait for that.
    win.delayedStartupPromise?.then(() => {
      if (this.#gone) return;
      const { ExtensionsUI } = win, look = () => this.#look();
      ExtensionsUI.on('change', look);
      this.#off = () => ExtensionsUI.off('change', look);
      look();
    });
  }

  get list() {
    const { ExtensionsUI } = this.#win, imports = this.#imports;
    const asks = [
      ...[...ExtensionsUI.updates].map(({ addon }) => ({ kind: 'update', addon })),
      ...[...ExtensionsUI.sideloaded].map(addon => ({ kind: 'added', addon })),
    ].map(({ kind, addon }) => ({ id: `${kind}:${addon.id}`, kind, name: addon.name, icon: ownIcon(addon.iconURL) }));
    return imports.canCompleteOrCancelInstalls ? [{ id: IMPORTED, kind: IMPORTED, count: imports.importedAddonIDs.length }, ...asks] : asks;
  }

  on(name, fn) { return this.#events.on(name, fn); }

  // Shows what is asked for, with a yes and a no. Those brought over are added at once.
  answer(id) {
    const { ExtensionsUI, gBrowser } = this.#win, [kind] = id.split(':', 1), named = addon => `${kind}:${addon.id}` === id;
    if (kind === IMPORTED) { this.#imports.completeInstalls(); return; }
    const update = kind === 'update' && [...ExtensionsUI.updates].find(({ addon }) => named(addon));
    const added = kind === 'added' && [...ExtensionsUI.sideloaded].find(named);
    if (update) ExtensionsUI.showUpdate(gBrowser, update);
    else if (added) ExtensionsUI.showSideloaded(gBrowser, added);
  }

  // Those brought over are not wanted after all.
  refuse(id) { if (id === IMPORTED) this.#imports.cancelInstalls(); }

  get #imports() {
    return this.#win.ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs').AMBrowserExtensionsImport;
  }

  // fresh: what was not there before, and only for the window in front, so that it is said once.
  #look() {
    const asks = this.list, fresh = asks.filter(({ id }) => !this.#known.has(id));
    this.#known = new Set(asks.map(({ id }) => id));
    this.#events.emit('change', { fresh: this.#win.BrowserWindowTracker.getTopWindow() === this.#win ? fresh : [] });
  }

  dispose() { this.#gone = true; this.#off?.(); }
}
