// How Firefox starts, and whether links from other apps come to it: the contract's StartupHost.

import { FirefoxMenuEntry } from './menu-entry.mjs';
import { FirefoxXfceBrowser } from './xfce-browser.mjs';

const WINDOWS_11 = 22000;   // its first build
const PAGE = 'browser.startup.page', HOME = 1, LAST_TABS = 3;

export class FirefoxStartup {
  #win; #shell; #entry; #desktop;

  // entry: Vitre's place in the app menu, where the system does not see to that. desktop: the choice of a
  // browser that some desktops have besides.
  constructor(win, { entry = null, desktop = null } = {}) {
    this.#win = win;
    this.#shell = win.getShellService?.() ?? null;
    this.#entry = entry;
    this.#desktop = desktop;
  }

  static of(win, prefs) {
    const entry = FirefoxMenuEntry.supportedBy(win) ? new FirefoxMenuEntry(win, prefs) : null;
    return new FirefoxStartup(win, { entry, desktop: entry && FirefoxXfceBrowser.supportedBy(win) ? new FirefoxXfceBrowser(win, entry.app) : null });
  }

  get first() {
    const { Cc, Ci } = this.#win;
    try { return Cc['@mozilla.org/browser/clh;1'].getService(Ci.nsIBrowserHandler).firstRunProfile; } catch { return false; }
  }

  get reopens() { return this.#win.Services.prefs.getIntPref(PAGE, HOME) === LAST_TABS; }
  setReopens(on) { this.#win.Services.prefs.setIntPref(PAGE, on ? LAST_TABS : HOME); }

  get canBeDefault() { return !!this.#shell; }

  async isDefault() {
    try { if (await this.#desktop?.isChosen() === false) return false; } catch { return false; }
    try { if (this.#shell.isDefaultBrowser(false, false)) return true; } catch { return false; }
    try { return await this.#entry?.isDefault() ?? false; } catch { return false; }
  }

  // Windows lets nobody but the user choose, so its settings open, at Vitre's own page in Windows 11
  // and at the list of all kinds in Windows 10.
  get lastStep() {
    const { Services } = this.#win;
    if (Services.appinfo.OS !== 'WINNT') return '';
    return Services.sysinfo.getProperty('build') >= WINDOWS_11 ? 'Press \u201cSet default\u201d in the window that opened' : 'Choose Vitre under \u201cWeb browser\u201d there';
  }

  // Linux finds a browser by its place in the app menu, so that comes first.
  async makeDefault() {
    await this.settle({ asked: true });
    try { await this.#shell.setDefaultBrowser(false); } catch (e) { console.error('Vitre: making it the default browser', e); }
    try { await this.#desktop?.choose(); } catch (e) { console.error('Vitre: as the browser of the desktop', e); }
    return await this.isDefault() || this.#byEntry();
  }

  // Where Firefox's own way led nowhere. The desktop notices a little later.
  async #byEntry() {
    try { if (!await this.#entry?.makeDefault()) return false; } catch (e) { console.error('Vitre: its entry as the default browser', e); return false; }
    for (let i = 0; i < 20 && !await this.isDefault(); i++) await new Promise(done => this.#win.setTimeout(done, 150));
    return this.isDefault();
  }

  async settle({ asked = false } = {}) {
    try { await this.#entry?.write({ asked }); } catch (e) { console.error('Vitre: its entry in the app menu', e); }
  }
}
