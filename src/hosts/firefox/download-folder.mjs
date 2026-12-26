// Where files are saved (issue #363): Firefox's own settings for it, which its settings page has too.

const ASKS_NOT = 'browser.download.useDownloadDir', FOLDER = 'browser.download.dir', KIND = 'browser.download.folderList';
const CHOSEN = 2;   // of KIND: the folder in FOLDER, not the desktop or the system's own

export class DownloadFolder {
  #win; #downloads;

  // Downloads: Firefox's module of that name.
  constructor(win, Downloads) {
    this.#win = win;
    this.#downloads = Downloads;
  }

  async #file() {
    const { FileUtils } = this.#win.ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs');
    return new FileUtils.File(await this.#downloads.getPreferredDownloadsDirectory());
  }

  // { name, path, free, asks }: free is the room on its disk in bytes, or null where that cannot be
  // told; asks: whether Firefox asks for a place each time.
  async read() {
    const file = await this.#file();
    let free = null;
    try { free = file.diskSpaceAvailable; } catch { /* it is not there now */ }
    return { name: file.leafName, path: file.path, free, asks: !this.#win.Services.prefs.getBoolPref(ASKS_NOT, true) };
  }

  async open() { (await this.#file()).launch(); }

  askEachTime(on) { this.#win.Services.prefs.setBoolPref(ASKS_NOT, !on); }

  // Asks for another one. Resolves to whether one was chosen.
  async choose() {
    const { Cc, Ci, Services, browsingContext } = this.#win;
    const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
    picker.init(browsingContext, 'Choose where files are saved', Ci.nsIFilePicker.modeGetFolder);
    try { picker.displayDirectory = await this.#file(); } catch { /* it starts wherever it likes */ }
    if (await new Promise(resolve => picker.open(resolve)) !== Ci.nsIFilePicker.returnOK) return false;
    Services.prefs.setComplexValue(FOLDER, Ci.nsIFile, picker.file);
    Services.prefs.setIntPref(KIND, CHOSEN);
    return true;
  }
}
