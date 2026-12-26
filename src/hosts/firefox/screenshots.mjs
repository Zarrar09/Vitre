// Pictures taken of a page with Firefox's own tool, for this window (ScreenshotWatch.sys.mjs).

export class FirefoxScreenshots {
  #win; #shared;

  constructor(win) {
    this.#win = win;
    this.#shared = win.ChromeUtils.importESModule(new URL('./ScreenshotWatch.sys.mjs', import.meta.url).href).ScreenshotWatch;
  }

  onKept(fn) { this.#shared.watch(this.#win, fn); }
  // Whether one is on its way to the disk, which is a download as any other.
  get saving() { return this.#shared.isSaving(this.#win); }
  dispose() { this.#shared.leave(this.#win); }
}
