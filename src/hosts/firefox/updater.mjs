// The host's release.update (issue #381): gets the installer of a new Vitre, and hands over to it. The
// installer has a way to start for this (/update= in engine/installer/window.nsi): it waits until Vitre
// has closed, puts the new one in its place and opens it.

import { mayQuit, quit } from './quitting.mjs';

const FOLDER = 'vitre-update';          // in Windows' folder for files that may go
const PIECE = 4 * 2 ** 20;              // written at once
const OLD = 60 * 60 * 1000;             // what is newer may be in use, by another window or the installer itself
const RESUMES = 'browser.sessionstore.resume_session_once';
const refuse = reason => Object.assign(new Error(reason), { reason });

const folderOf = win => win.Services.dirsvc.get('GreD', win.Ci.nsIFile);

export class FirefoxUpdater {
  #win; #profiles;

  // Only where the installer put Vitre, which leaves its log there. A copy out of the zip or out of a
  // build is somebody's own business.
  static supportedBy(win) {
    if (win.Services.appinfo.OS !== 'WINNT') return false;
    const log = folderOf(win);
    log.append('uninstall');
    log.append('uninstall.log');
    return log.exists();
  }

  constructor(win, { profiles = null } = {}) {
    this.#win = win;
    this.#profiles = profiles;
  }

  get #folder() { return this.#win.PathUtils.join(this.#win.PathUtils.tempDir, FOLDER); }

  async #is(path, { sha256 }) {
    const { IOUtils } = this.#win;
    return await IOUtils.exists(path) && await IOUtils.computeHexDigest(path, 'sha256') === sha256;
  }

  async get(installer, { onPart = () => {}, signal } = {}) {
    const { IOUtils, PathUtils } = this.#win, folder = this.#folder, path = PathUtils.join(folder, `Vitre-setup-${installer.sha256.slice(0, 12)}.exe`);
    if (await this.#is(path, installer)) return path;
    await this.tidy();
    await IOUtils.makeDirectory(folder, { ignoreExisting: true });
    const part = await IOUtils.createUniqueFile(folder, 'part');
    try {
      await this.#fetch(installer, part, onPart, signal);
      if (!await this.#is(part, installer)) throw refuse('What arrived is not the new Vitre');
      await IOUtils.move(part, path);
      return path;
    } finally { await IOUtils.remove(part, { ignoreAbsent: true }).catch(() => {}); }
  }

  // Takes away the installers of earlier updates.
  async tidy() {
    const { IOUtils } = this.#win, before = Date.now() - OLD;
    for (const path of await IOUtils.getChildren(this.#folder, { ignoreAbsent: true })) {
      try { if ((await IOUtils.stat(path)).lastModified < before) await IOUtils.remove(path); } catch { /* in use: another time */ }
    }
  }

  async #fetch({ url, size }, path, onPart, signal) {
    const { IOUtils, fetch } = this.#win, answer = await fetch.call(this.#win, url, { credentials: 'omit', cache: 'no-store', signal });
    if (!answer.ok) throw new Error(`GitHub answered with ${answer.status}`);
    let pieces = [], held = 0, had = 0;
    const write = async () => {
      const all = new Uint8Array(held);
      let at = 0;
      for (const piece of pieces) { all.set(piece, at); at += piece.length; }
      pieces = [];
      held = 0;
      await IOUtils.write(path, all, { mode: 'append' });
    };
    for await (const piece of answer.body) {
      pieces.push(piece);
      held += piece.length;
      had += piece.length;
      if (had > size) throw refuse('What arrived is not the new Vitre');
      if (held >= PIECE) await write();
      onPart(had / size);
    }
    await write();
  }

  async run(path, installer) {
    const { Cc, Ci, Services } = this.#win;
    if (!await this.#is(path, installer)) throw refuse('The new Vitre has to be downloaded again');
    const [other] = await this.#profiles?.openOthers() ?? [];
    if (other) throw refuse(`Close the window of ${other} first`);
    if (!mayQuit(this.#win)) return false;
    Services.prefs.setBoolPref(RESUMES, true);
    const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile), program = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
    file.initWithPath(path);
    program.init(file);
    program.runw(false, [`/update=${folderOf(this.#win).path}`], 1);
    quit(this.#win);
    return true;
  }
}
