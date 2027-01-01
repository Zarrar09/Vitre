// The host's release.update where Vitre came as a package of the system (issue #435): on Ubuntu, Mint and
// Debian. Only the administrator may change what is installed, so the system asks for the password, and
// what runs then is a small program of the package's own (engine/debian/install-update).

import { FILES } from '../../core/updates.mjs';
import { quit } from './quitting.mjs';
import { ReleaseFile, refuse } from './release-file.mjs';
import { outcome } from './run-program.mjs';
import { folderOf, keepRoom, makeRoom } from './updater.mjs';

const ASKS = '/usr/bin/pkexec', CHANGED_THEIR_MIND = 126;

const installerOf = win => {
  const file = folderOf(win);
  file.append('install-update');
  return file;
};

export class FirefoxPackageUpdater {
  static file = FILES.deb;
  #win; #profiles; #file;

  static supportedBy(win) {
    const { Services } = win;
    return Services.appinfo.OS === 'Linux' && Services.appinfo.name === 'Vitre' && installerOf(win).exists();
  }

  constructor(win, { profiles = null } = {}) {
    this.#win = win;
    this.#profiles = profiles;
    this.#file = new ReleaseFile(win);
  }

  get(file, how) { return this.#file.get(file, how); }
  tidy() { return this.#file.tidy(); }

  async run(path, file) {
    const win = this.#win;
    if (!await this.#file.is(path, file)) throw refuse('The new Vitre has to be downloaded again');
    if (!await win.IOUtils.exists(ASKS)) throw refuse('Open the package from the release page to install it');
    if (!await makeRoom(win, this.#profiles)) return false;
    // The system copes with a program whose files are replaced while it runs, so Vitre stays open until then.
    const ended = await outcome(win, ASKS, [installerOf(win).path, path, file.sha256]);
    if (ended !== 0) keepRoom(win);
    if (ended === CHANGED_THEIR_MIND) return false;
    if (ended !== 0) throw refuse('The new Vitre could not be installed');
    quit(win, { again: true });
    return true;
  }
}
