// How Firefox starts, and whether links from other apps come to it: the contract's StartupHost.

const WINDOWS_11 = 22000;   // its first build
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

  // Windows lets nobody but the user choose, so its settings open, at Vitre's own page in Windows 11
  // and at the list of all kinds in Windows 10.
  get lastStep() {
    const { Services } = this.#win;
    if (Services.appinfo.OS !== 'WINNT') return '';
    return Services.sysinfo.getProperty('build') >= WINDOWS_11 ? 'Press \u201cSet default\u201d in the window that opened' : 'Choose Vitre under \u201cWeb browser\u201d there';
  }

  async makeDefault() {
    try { await this.#shell.setDefaultBrowser(false); } catch (e) { console.error('Vitre: making it the default browser', e); }
    return this.isDefault();
  }
}
