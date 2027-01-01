// The host's release.update on Linux (issue #420), where Vitre is a folder somebody unpacked. The new one
// is unpacked beside it, and once Vitre has closed the two change places: a program cannot be swapped
// while it runs.

import { FILES } from '../../core/updates.mjs';
import { quit } from './quitting.mjs';
import { ReleaseFile, refuse } from './release-file.mjs';
import { outcome, start } from './run-program.mjs';
import { folderOf, makeRoom } from './updater.mjs';

const SHELL = '/bin/sh', TAR = ['/usr/bin/tar', '/bin/tar'];
// Put behind the folder's name. Nobody calls a folder of their own this, so these may be removed.
export const NEXT = '.update-new', BEFORE = '.update-old';
const RULES = 'distribution/policies.json';       // somebody's own, and the only such file Firefox reads here

// $1: the browser's process. $2: its folder. Waits a minute at most, and puts the old one back if the new one
// does not get there.
export const SWAP = `
rounds=0
while kill -0 "$1" 2> /dev/null; do
  rounds=$((rounds + 1))
  [ "$rounds" -gt 600 ] && exit 1
  sleep 0.1
done
rm -rf "$2${BEFORE}"
mv "$2" "$2${BEFORE}" || exit 1
mv "$2${NEXT}" "$2" || mv "$2${BEFORE}" "$2"
if [ -f "$2${BEFORE}/${RULES}" ]; then
  mkdir -p "$2/distribution"
  cp "$2${BEFORE}/${RULES}" "$2/${RULES}"
fi
"$2/vitre" > /dev/null 2>&1 &
rm -rf "$2${BEFORE}"
`;

export class FirefoxFolderUpdater {
  static file = FILES.linux;
  #win; #profiles; #file;

  // Not where a package put Vitre: that folder is the system's (package-updater.mjs).
  static supportedBy(win) {
    const { Services } = win;
    if (Services.appinfo.OS !== 'Linux' || Services.appinfo.name !== 'Vitre') return false;
    try {
      const folder = folderOf(win);
      return folder.isWritable() && folder.parent.isWritable();
    } catch { return false; }
  }

  constructor(win, { profiles = null } = {}) {
    this.#win = win;
    this.#profiles = profiles;
    this.#file = new ReleaseFile(win);
  }

  get(archive, how) { return this.#file.get(archive, how); }

  async tidy() {
    await this.#file.tidy();
    await this.#win.IOUtils.remove(`${folderOf(this.#win).path}${NEXT}`, { recursive: true, ignoreAbsent: true });
  }

  async run(path, archive) {
    const { IOUtils, PathUtils, Services } = this.#win, folder = folderOf(this.#win).path, next = `${folder}${NEXT}`;
    if (!await this.#file.is(path, archive)) throw refuse('The new Vitre has to be downloaded again');
    await IOUtils.remove(next, { recursive: true, ignoreAbsent: true });
    await IOUtils.makeDirectory(next);
    const tar = (await Promise.all(TAR.map(async at => await IOUtils.exists(at) && at))).find(Boolean);
    // The folder in the archive is called vitre, whatever this one is called.
    if (!tar || await outcome(this.#win, tar, ['-xf', path, '-C', next, '--strip-components=1']) !== 0 || !await IOUtils.exists(PathUtils.join(next, 'vitre'))) {
      throw refuse('The new Vitre could not be unpacked');
    }
    if (!await makeRoom(this.#win, this.#profiles)) return false;
    start(this.#win, SHELL, ['-c', SWAP, 'vitre-update', String(Services.appinfo.processID), folder]);
    quit(this.#win);
    return true;
  }
}
