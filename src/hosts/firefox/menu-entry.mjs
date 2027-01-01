// Vitre's place in the app menu of a Linux desktop (issue #420). A Vitre that somebody unpacked has nothing
// that installs it, so it writes its entry itself, for this user only. A package brings its own
// (scripts/package-deb.mjs).

import { copyIn, mayRemove, mayWrite, menuEntry } from '../../core/menu-entry.mjs';

export const ID = 'vitre';                       // MOZ_APP_REMOTINGNAME in engine/branding/vitre/configure.sh
export const ABOUT = 'A browser with nothing in the way';
const WRITTEN = 'state.menuEntry';        // the program of the entry this profile's Vitre wrote last

export class FirefoxMenuEntry {
  #win; #prefs;

  // Not in Firefox with Vitre's interface in it.
  static supportedBy(win) { return win.Services.appinfo.OS === 'Linux' && win.Services.appinfo.name === 'Vitre'; }

  constructor(win, prefs) {
    this.#win = win;
    this.#prefs = prefs;
  }

  // Its folder is the system's, where a package put it.
  get #packaged() {
    const { Services, Ci } = this.#win;
    try { return !Services.dirsvc.get('GreD', Ci.nsIFile).isWritable(); } catch { return true; }
  }

  get #path() {
    const { PathUtils, Services, Ci } = this.#win, own = Services.env.get('XDG_DATA_HOME');
    const data = own.startsWith('/') ? own : PathUtils.join(Services.dirsvc.get('Home', Ci.nsIFile).path, '.local', 'share');
    return PathUtils.join(data, 'applications', `${ID}.desktop`);
  }

  get #mine() {
    const { PathUtils, Services, Ci } = this.#win, folder = Services.dirsvc.get('GreD', Ci.nsIFile).path;
    return {
      id: ID, name: Services.appinfo.name, about: ABOUT, build: Services.appinfo.appBuildID,
      program: PathUtils.join(folder, ID),                    // what runs is vitre-bin, which this one starts
      icon: PathUtils.join(folder, 'browser', 'chrome', 'icons', 'default', 'default128.png'),
    };
  }

  // asked: somebody wants it now, also when they took it away before. Resolves to whether the entry leads here.
  async write({ asked = false } = {}) {
    const { IOUtils, PathUtils } = this.#win, path = this.#path, mine = this.#mine, text = menuEntry(mine);
    const there = await IOUtils.exists(path) ? await IOUtils.readUTF8(path) : null;
    const exists = there !== null && await IOUtils.exists(copyIn(there)?.program ?? path);
    if (this.#packaged) {
      const goes = mayRemove({ mine, there, exists });
      if (goes) await IOUtils.remove(path, { ignoreAbsent: true });
      return goes || there === null;
    }
    if (there === text) return true;
    if (!mayWrite({ mine, there, exists, removed: !asked && this.#prefs.get(WRITTEN, '') === mine.program })) return false;
    await IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true });
    await IOUtils.writeUTF8(path, text, { tmpPath: `${path}.part` });
    this.#prefs.set(WRITTEN, mine.program);
    return true;
  }
}
