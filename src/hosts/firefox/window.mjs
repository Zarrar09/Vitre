// How the glass looks over the background Vitre paints around the page (issues #86 and
// #100). The window itself is never see-through: other apps and the desktop never show in
// it, so every system gets every look. Clear shows the background sharp, frosted blurs it
// in the window, and solid is for reduced transparency. Vitre once asked Windows for an
// acrylic backdrop for frosted; that is undone where it was set.
const PAGE_FILLS = 'inDOMFullscreen';
const ACRYLIC = 2; // widget.windows.mica.toplevel-backdrop: DWMSBT_TRANSIENTWINDOW

export class FirefoxWindow {
  #win;
  constructor(win) { this.#win = win; }

  get backdrops() { return ['clear', 'frosted', 'solid']; }

  // Returns the look in use.
  setBackdrop(kind) {
    const { Services, document: doc } = this.#win;
    const use = this.backdrops.includes(kind) ? kind : 'solid';
    const prefs = Services.prefs;
    if (Services.appinfo.OS === 'WINNT' && prefs.prefHasUserValue('widget.windows.mica')
      && prefs.getBoolPref('widget.windows.mica') && prefs.getIntPref('widget.windows.mica.toplevel-backdrop', 0) === ACRYLIC) {
      // Only undo what Vitre set; a system backdrop chosen by hand stays.
      prefs.clearUserPref('widget.windows.mica');
      prefs.clearUserPref('widget.windows.mica.toplevel-backdrop');
    }
    doc.documentElement.setAttribute('vitre-backdrop', use);
    return use;
  }

  // A picture of the window as it is now, with the page in it.
  still() {
    const { browsingContext, DOMRect, innerWidth, innerHeight, devicePixelRatio } = this.#win;
    return browsingContext.currentWindowGlobal.drawSnapshot(new DOMRect(0, 0, innerWidth, innerHeight), devicePixelRatio, 'transparent');
  }

  // The window buttons. Closing goes through Firefox, which asks first when several tabs
  // would close.
  minimize() { this.#win.minimize(); }
  toggleMaximize() {
    const win = this.#win;
    if (win.fullScreen) win.fullScreen = false;
    else if (win.windowState === win.STATE_MAXIMIZED) win.restore();
    else win.maximize();
  }
  close() {
    const win = this.#win;
    if (win.BrowserCommands?.tryToCloseWindow) win.BrowserCommands.tryToCloseWindow();
    else win.close();
  }
  get maximized() { return !!this.#win.fullScreen || this.#win.windowState === this.#win.STATE_MAXIMIZED; }

  // Hands the keys to the page.
  focusPage() { this.#win.gBrowser.selectedBrowser.focus(); }

  // A site's popup, or a site put on the taskbar as an app: one page, and tabs open elsewhere.
  get single() { return this.#win.toolbar?.visible === false || !!this.#win.document?.documentElement.hasAttribute('taskbartab'); }

  // A site's popup has the size the site asked for, and keeps it. A window that is not on the
  // screen yet cannot fill it, so a new one waits until Firefox has it up.
  async fillScreen() {
    if (this.single) return;
    await this.#win.delayedStartupPromise;
    if (!this.#win.closed) this.#win.fullScreen = true;
  }

  // Firefox marks its window while a page has the screen to itself, after F11 as well, when the
  // window itself does not change.
  get pageFills() { return !!this.#win.document?.documentElement.hasAttribute(PAGE_FILLS); }

  on(type, fn) {
    if (type !== 'change') return () => {};
    const handler = () => fn();
    this.#win.addEventListener('sizemodechange', handler);
    const marks = this.#win.document && new this.#win.MutationObserver(handler);
    marks?.observe(this.#win.document.documentElement, { attributes: true, attributeFilter: [PAGE_FILLS] });
    return () => { this.#win.removeEventListener('sizemodechange', handler); marks?.disconnect(); };
  }
}
