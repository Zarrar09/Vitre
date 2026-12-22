// Links and files that are dragged onto the tabs (issue #211). What may be opened from a drag,
// and in whose name it loads, is Firefox's to say, as it is for a drop on its own tab strip.

export class FirefoxDroppedLinks {
  #win; #tabs;

  constructor(win, tabs) {
    this.#win = win;
    this.#tabs = tabs;
  }

  get #handler() { return this.#win.Services.droppedLinkHandler; }

  accepts(event) { return this.#handler.canDropLink(event, true); }

  // Opens what was dropped, in the background unless Firefox's setting or Shift says otherwise.
  // Resolves to the ids of the new tabs, none when there is nothing to open.
  async open(event) {
    const { gBrowser, Services } = this.#win;
    let links = [];
    try { links = this.#handler.dropLinks(event, true); } catch { /* not allowed from where it came */ }
    if (!links.length) return [];
    // Read before anything is waited for: the drag is over after that.
    const how = {
      triggeringPrincipal: this.#handler.getTriggeringPrincipal(event),
      policyContainer: this.#handler.getPolicyContainer(event),
      allowThirdPartyFixup: true,
      inBackground: Services.prefs.getBoolPref('browser.tabs.loadInBackground', true) !== event.shiftKey,
      userContextId: gBrowser.selectedTab.getAttribute('usercontextid'),
    };
    const many = links.length >= Services.prefs.getIntPref('browser.tabs.maxOpenBeforeWarn', 15);
    if (many && !await gBrowser.OpenInTabsUtils.promiseConfirmOpenInTabs(links.length, this.#win)) return [];
    return gBrowser.loadTabs(links.map(link => link.url), how).map(tab => this.#tabs.idOf(tab));
  }
}
