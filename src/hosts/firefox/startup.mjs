// How Firefox starts, and whether links from other apps come to it: the contract's StartupHost.

const PAGE = 'browser.startup.page', HOME = 1, LAST_TABS = 3;

export class FirefoxStartup {
  #win; #shell;

  constructor(win) {
    this.#win = win;
    this.#shell = win.getShellService?.() ?? null;
  }

  get first() {
    const { Cc, Ci } = this.#win;
    try { return Cc['@mozilla.org/browser/clh;1'].getService(Ci.nsIBrowserHandler).firstRunProfile; } catch { return false; }
  }

  get reopens() { return this.#win.Services.prefs.getIntPref(PAGE, HOME) === LAST_TABS; }
  setReopens(on) { this.#win.Services.prefs.setIntPref(PAGE, on ? LAST_TABS : HOME); }

  get canBeDefault() { return !!this.#shell; }

  async isDefault() {
    try { return this.#shell.isDefaultBrowser(false, false); } catch { return false; }
  }

  // Firefox tries the quiet way first; where Windows does not let it, Windows' own settings open.
  async makeDefault() {
    try { await this.#shell.setDefaultBrowser(false); } catch (e) { console.error('Vitre: making it the default browser', e); }
    return this.isDefault();
  }
}
