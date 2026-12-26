// A small picture of a file that is one (issue #363). What came from the web may be made to break
// whatever reads it, so nothing of it is decoded in the browser's own process: Firefox does that in
// one that may do nothing else, and hands back plain pixels (its moz-remote-image: addresses, made
// for the icons of websites). They are made one after the other, and kept as small as they are shown.

import { pictureSize } from '../../core/picture-size.mjs';

const SIDE = 84;                        // twice what the largest tile takes
const HEAD = 256 * 1024;                // where a file says how large its picture is
const KEPT = 200;                       // of the pictures made, those asked for last
const MAX_FILE = 40 * 1024 * 1024, MAX_PIXELS = 100e6, MAX_RATIO = 6;
const KNOWN = /\.(jpe?g|png|gif|webp|bmp)$/i;

export class DownloadPictures {
  #win;
  #made = new Map();                    // path and time -> a promise of a canvas or null
  #last = Promise.resolve();

  constructor(win) { this.#win = win; }

  static has(name) { return KNOWN.test(name); }

  // Resolves to a square canvas of its own for whoever asks, or null when there is no picture.
  // changed: when the file was made, since another may come to have its name.
  async of(path, changed) {
    const key = `${changed} ${path}`;
    if (!this.#made.has(key)) {
      const made = this.#last.then(() => this.#make(path)).catch(() => null);
      this.#made.set(key, made);
      this.#last = made;
      if (this.#made.size > KEPT) this.#made.delete(this.#made.keys().next().value);
    }
    const picture = await this.#made.get(key);
    return picture && this.#square(picture, picture.width, picture.height);
  }

  async #make(path) {
    const { IOUtils, File, URL } = this.#win;
    if ((await IOUtils.stat(path)).size > MAX_FILE) return null;
    const size = pictureSize(await IOUtils.read(path, { maxBytes: HEAD }));
    if (!size || size.width * size.height > MAX_PIXELS || Math.max(size.width / size.height, size.height / size.width) > MAX_RATIO) return null;
    const scale = Math.min(1, SIDE / Math.min(size.width, size.height));
    const width = Math.round(size.width * scale), height = Math.round(size.height * scale);
    const address = URL.createObjectURL(await File.createFromFileName(path));
    try { return this.#square(await this.#decoded(address, width, height), width, height); } finally { URL.revokeObjectURL(address); }
  }

  #decoded(url, width, height) {
    return new Promise((resolve, reject) => {
      const image = new this.#win.Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = `moz-remote-image://?${new URLSearchParams({ url, width, height })}`;
    });
  }

  // Its middle, as large as its shorter side.
  #square(image, width, height) {
    const canvas = this.#win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), side = Math.min(width, height);
    canvas.width = canvas.height = side;
    canvas.getContext('2d').drawImage(image, (side - width) / 2, (side - height) / 2);
    return canvas;
  }
}
