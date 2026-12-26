// The cursors Windows draws in Vitre (issue #168). The files are in the profile, one folder a
// look, and two prefs say which folder and how large; engine/patches/0005 reads them. The
// system's own cursor settings are never touched.

const FOLDER = 'vitre-cursors';
const FOLDER_PREF = 'vitre.cursor.folder', SIZE_PREF = 'vitre.cursor.size';
const NAME = /^[a-z0-9-]+$/;

export class FirefoxCursors {
  #win; #root;

  // Only Vitre's own build for Windows has the patch.
  static supportedBy({ Services }) {
    return Services.appinfo.OS === 'WINNT' && Services.appinfo.name === 'Vitre';
  }

  constructor(win) {
    this.#win = win;
    this.#root = win.PathUtils.join(win.PathUtils.profileDir, FOLDER);
  }

  #folder(name) { return this.#win.PathUtils.join(this.#root, name); }

  // The name of the set in use, or null. One from before the profile moved is not.
  get current() {
    const { Services, PathUtils } = this.#win;
    const folder = Services.prefs.getStringPref(FOLDER_PREF, '');
    const name = folder && PathUtils.filename(folder);
    return name && folder === this.#folder(name) ? name : null;
  }

  // Keeps a set and has Windows draw it. draw(): a Map of a CSS cursor's name to its bytes. Every
  // window hears that another one was picked; the one in front keeps it for all of them, or they
  // would write the same files over each other's (issue #300).
  async use(name, draw) {
    const { BrowserWindowTracker } = this.#win;
    if ((BrowserWindowTracker.getTopWindow() ?? this.#win) !== this.#win) return;
    const files = draw();
    if (![name, ...files.keys()].every(n => NAME.test(n))) throw new Error('Not a name for a cursor');
    const { IOUtils, PathUtils, Services } = this.#win, folder = this.#folder(name);
    await IOUtils.makeDirectory(folder, { ignoreExisting: true });
    await Promise.all([...files].map(([shape, bytes]) => {
      const path = PathUtils.join(folder, `${shape}.cur`);
      return IOUtils.write(path, bytes, { tmpPath: `${path}.tmp` });
    }));
    Services.prefs.setStringPref(FOLDER_PREF, folder);
    await this.#removeAllBut(folder);
  }

  // Back to the system's own.
  async clear() {
    const { Services } = this.#win;
    if (!Services.prefs.prefHasUserValue(FOLDER_PREF)) return;
    Services.prefs.clearUserPref(FOLDER_PREF);
    await this.#removeAllBut(null);
  }

  resize(px) { this.#win.Services.prefs.setIntPref(SIZE_PREF, px); }

  async #removeAllBut(kept) {
    const { IOUtils } = this.#win;
    const folders = await IOUtils.getChildren(this.#root, { ignoreAbsent: true });
    await Promise.all(folders.filter(f => f !== kept).map(f => IOUtils.remove(f, { recursive: true, ignoreAbsent: true })));
  }
}
