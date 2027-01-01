// The file of a new Vitre: fetched from its release, kept only when it is what the release says it is,
// and taken away again. What happens with it then is the updaters' (updater.mjs, folder-updater.mjs,
// package-updater.mjs).

const FOLDER = 'vitre-update';
const PIECE = 4 * 2 ** 20;              // written at once
const OLD = 60 * 60 * 1000;             // what is newer may be in use, by another window or the installer itself
export const refuse = reason => Object.assign(new Error(reason), { reason });
const STRANGE = 'What arrived is not the new Vitre';

export class ReleaseFile {
  #win;

  constructor(win) { this.#win = win; }

  // Where files may go at any time. On Linux everybody who uses the computer shares the system's folder for
  // that, and could put something else in once the file was looked at, so there it is the profile's own.
  get #folder() {
    const { PathUtils, Services } = this.#win;
    return PathUtils.join(Services.appinfo.OS === 'Linux' ? PathUtils.localProfileDir : PathUtils.tempDir, FOLDER);
  }

  async is(path, { sha256 }) {
    const { IOUtils } = this.#win;
    return await IOUtils.exists(path) && await IOUtils.computeHexDigest(path, 'sha256') === sha256;
  }

  // Resolves to its path, which begins with its name: Vitre-setup-0123456789ab.exe.
  async get(file, { onPart = () => {}, signal } = {}) {
    const { IOUtils, PathUtils } = this.#win, folder = this.#folder;
    const [, name, kind] = /([^/.]+)(\.[^/]+)$/.exec(file.url), path = PathUtils.join(folder, `${name}-${file.sha256.slice(0, 12)}${kind}`);
    if (await this.is(path, file)) return path;
    await this.tidy();
    await IOUtils.makeDirectory(folder, { ignoreExisting: true });
    const part = await IOUtils.createUniqueFile(folder, 'part');
    try {
      await this.#fetch(file, part, onPart, signal);
      if (!await this.is(part, file)) throw refuse(STRANGE);
      await IOUtils.move(part, path);
      return path;
    } finally { await IOUtils.remove(part, { ignoreAbsent: true }).catch(() => {}); }
  }

  // Takes away the files of earlier updates.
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
      if (had > size) throw refuse(STRANGE);
      if (held >= PIECE) await write();
      onPart(had / size);
    }
    await write();
  }
}
