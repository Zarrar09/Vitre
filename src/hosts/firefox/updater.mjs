// The host's release.update on Windows (issue #381): gets the installer of a new Vitre, and hands over to
// it. The installer has a way to start for this (/update= in engine/installer/window.nsi): it waits until
// Vitre has closed, puts the new one in its place and opens it.

import { FILES } from '../../core/updates.mjs';
import { mayQuit, quit } from './quitting.mjs';
import { ReleaseFile, refuse } from './release-file.mjs';

const RESUMES = 'browser.sessionstore.resume_session_once';

export const folderOf = win => win.Services.dirsvc.get('GreD', win.Ci.nsIFile);

// Every window of Vitre has to go, also those of other people's profiles: a file in use stays as it is.
export async function makeRoom(win, profiles) {
  const [other] = await profiles?.openOthers() ?? [];
  if (other) throw refuse(`Close the window of ${other} first`);
  if (!mayQuit(win)) return false;
  win.Services.prefs.setBoolPref(RESUMES, true);
  return true;
}

// Nothing came of it: the next start is one like any other.
export const keepRoom = win => win.Services.prefs.clearUserPref(RESUMES);

export class FirefoxUpdater {
  static file = FILES.win;
  #win; #profiles; #file;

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
    this.#file = new ReleaseFile(win);
  }

  get(installer, how) { return this.#file.get(installer, how); }
  tidy() { return this.#file.tidy(); }

  async run(path, installer) {
    const { Cc, Ci } = this.#win;
    if (!await this.#file.is(path, installer)) throw refuse('The new Vitre has to be downloaded again');
    if (!await makeRoom(this.#win, this.#profiles)) return false;
    const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile), program = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
    file.initWithPath(path);
    program.init(file);
    program.runw(false, [`/update=${folderOf(this.#win).path}`], 1);
    quit(this.#win);
    return true;
  }
}
