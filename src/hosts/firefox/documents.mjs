// Small files of Vitre's own, as JSON in a folder of the profile (DocumentHost in
// src/core/host.mjs). Firefox does what it is asked for with files one after the other, for all
// windows, so what one window wrote is there for the next that reads.

const NAME = /^[\w-]+$/;

export class FirefoxDocuments {
  shared = true;
  #win; #dir;

  constructor(win, folder) {
    this.#win = win;
    this.#dir = win.PathUtils.join(win.PathUtils.profileDir, folder);
  }

  #path(name) {
    if (!NAME.test(name)) throw new Error(`Not a document's name: ${name}`);
    return this.#win.PathUtils.join(this.#dir, `${name}.json`);
  }

  // Null for one that is not there, or that cannot be read.
  async read(name) {
    try { return await this.#win.IOUtils.readJSON(this.#path(name)); } catch { return null; }
  }

  // Asked for before this returns, so it is done even when the window is going away. The file is
  // whole at any time: the new one is put beside it and takes its place.
  write(name, value) {
    const { IOUtils } = this.#win, path = this.#path(name);
    IOUtils.makeDirectory(this.#dir, { ignoreExisting: true });
    return IOUtils.writeJSON(path, value, { tmpPath: `${path}.tmp` });
  }

  remove(name) { return this.#win.IOUtils.remove(this.#path(name), { ignoreAbsent: true }); }

  async names() {
    const { IOUtils, PathUtils } = this.#win;
    const files = await IOUtils.getChildren(this.#dir, { ignoreAbsent: true });
    return files.map(f => PathUtils.filename(f)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
  }
}
