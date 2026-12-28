// The files Vitre asks for and keeps: settings that are saved and opened, the photo behind the
// glass and the profile picture.

// Each is a folder in the profile, and what its files are called.
const BACKGROUNDS = 'vitre-backgrounds', BACKGROUND_NAME = /^background-\d+\.(jpg|png|webp|avif)$/;
const PICTURES = 'vitre-pictures', PICTURE_NAME = /^picture-\d+\.webp$/;
const PICTURE_SIZE = 128;
const MAX_PHOTO = 40 * 1024 * 1024, MAX_TEXT = 4 * 1024 * 1024;
const SITE_ICON_SIZE = 64;
const PHOTOS = '*.jpg; *.jpeg; *.png; *.webp; *.avif';
const refuse = reason => Object.assign(new Error(reason), { reason });

// Native save and open dialogs. A download link or file input in the browser chrome is not
// a reliable way to move files, so settings export and import go through nsIFilePicker.
export class FirefoxFiles {
  #win;

  constructor(win) { this.#win = win; }

  // mode: 'modeOpen', 'modeOpenMultiple' or 'modeSave'. filter: [its name, its patterns].
  // Resolves to the paths, none when the dialog was cancelled.
  async #ask(mode, title, filter, name = '') {
    const win = this.#win;
    const Ci = win.Ci ?? win.Components.interfaces;
    const Cc = win.Cc ?? win.Components.classes;
    const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
    fp.init(win.browsingContext, title, Ci.nsIFilePicker[mode]);
    fp.appendFilter(...filter);
    if (name) fp.defaultString = name;
    const result = await new Promise(resolve => fp.open(resolve));
    if (result === Ci.nsIFilePicker.returnCancel) return [];
    return mode === 'modeOpenMultiple' ? [...fp.files].map(file => file.path) : [fp.file.path];
  }

  // Resolves to true when written, false when the dialog was cancelled.
  async save(name, text) {
    const [path] = await this.#ask('modeSave', 'Save Vitre file', ['JSON', '*.json'], name);
    if (!path) return false;
    await this.#win.IOUtils.writeUTF8(path, text);
    return true;
  }

  // Resolves to the file text, or null when the dialog was cancelled.
  async open() {
    const [path] = await this.#ask('modeOpen', 'Open Vitre file', ['JSON', '*.json']);
    return path ? this.#win.IOUtils.readUTF8(path) : null;
  }

  // SVG files for icons, or an icon pack. Resolves to [{ name, text }], none when cancelled.
  async openIcons() {
    const paths = await this.#ask('modeOpenMultiple', 'Choose SVG icons or an icon pack', ['Icons', '*.svg; *.json']);
    return Promise.all(paths.map(async path => ({ name: this.#win.PathUtils.filename(path), text: await this.#text(path) })));
  }

  // The text of one SVG file, or null.
  async openSvg() {
    const [path] = await this.#ask('modeOpen', 'Choose an SVG icon', ['SVG', '*.svg']);
    return path ? this.#text(path) : null;
  }

  async #text(path) {
    const { IOUtils } = this.#win;
    if ((await IOUtils.stat(path)).size > MAX_TEXT) throw refuse('That file is too large');
    return IOUtils.readUTF8(path);
  }

  // Asks for a photo. Resolves to its { path, ext }, or null when the dialog was cancelled;
  // throws with a message to show when the file will not do.
  async #photo(title) {
    const [path] = await this.#ask('modeOpen', title, ['Photos', PHOTOS]);
    return path ? this.#photoAt(path) : null;
  }

  async #photoAt(path) {
    const win = this.#win;
    const ext = path.match(/\.(jpe?g|png|webp|avif)$/i)?.[1].toLowerCase().replace('jpeg', 'jpg');
    if (!ext) throw refuse('Use a JPEG, PNG, WebP or AVIF photo');
    if ((await win.IOUtils.stat(path)).size > MAX_PHOTO) throw refuse('That photo is over 40 MB');
    return { path, ext };
  }

  // Keeps a file in a folder of the profile, as the only one there. write(target) puts it there.
  // home: the folder of another profile.
  async #keep(folder, name, write, home = this.#win.PathUtils.profileDir) {
    const { IOUtils, PathUtils } = this.#win;
    const dir = PathUtils.join(home, folder);
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    const target = PathUtils.join(dir, name);
    await write(target);
    for (const old of await IOUtils.getChildren(dir)) if (old !== target) await IOUtils.remove(old).catch(() => {});
    return name;
  }

  #kept(folder, name, home = this.#win.PathUtils.profileDir) {
    const { PathUtils } = this.#win;
    return PathUtils.toFileURI(PathUtils.join(home, folder, name));
  }

  // A photo for the background (issue #100). It is copied into the profile, so it stays when
  // the original moves. Resolves to its file name for the appearance.backgroundImage setting.
  async pickImage() {
    const photo = await this.#photo('Choose a background photo');
    return photo && this.#keep(BACKGROUNDS, `background-${Date.now()}.${photo.ext}`, target => this.#win.IOUtils.copy(photo.path, target));
  }

  // The address of a photo pickImage kept, or null for anything else.
  imageUrl(name) { return BACKGROUND_NAME.test(name ?? '') ? this.#kept(BACKGROUNDS, name) : null; }

  // A photo for the profile button (issue #119): its middle square, made small once and kept in
  // the profile. Resolves to its file name for the profile.picture setting.
  async pickPicture() {
    const small = await this.pickSquare();
    return small && this.keepPicture(small);
  }

  // The same in two steps, for a picture that is only kept later, or in another profile (issue #285).
  async pickSquare() {
    const photo = await this.#photo('Choose a picture');
    return photo && this.#square(photo, PICTURE_SIZE);
  }

  async keepPicture(blob, home) {
    const win = this.#win, bytes = new win.Uint8Array(await blob.arrayBuffer());
    return this.#keep(PICTURES, `picture-${Date.now()}.webp`, target => win.IOUtils.write(target, bytes), home);
  }

  // An icon for a site (issue #59): { svg } with the text of an SVG, { photo } with the middle
  // square of a photo, small and as an address, or null.
  async pickSiteIcon() {
    const [path] = await this.#ask('modeOpen', 'Choose an icon', ['Photos and SVG', `*.svg; ${PHOTOS}`]);
    if (!path) return null;
    if (/\.svg$/i.test(path)) return { svg: await this.#text(path) };
    const blob = await this.#square(await this.#photoAt(path), SITE_ICON_SIZE), reader = new this.#win.FileReader();
    return new Promise((resolve, reject) => {
      reader.onload = () => resolve({ photo: reader.result });
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  // The middle square of a photo as a small WebP.
  async #square(photo, size) {
    const win = this.#win;
    const bitmap = await win.createImageBitmap(new win.Blob([await win.IOUtils.read(photo.path)])).catch(() => { throw refuse('That file could not be read as a photo'); });
    const { width, height } = bitmap, side = Math.min(width, height);
    const canvas = new win.OffscreenCanvas(size, size), ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);
    bitmap.close();
    return canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
  }

  // The address of a photo pickPicture kept, or null for anything else.
  pictureUrl(name, home) { return PICTURE_NAME.test(name ?? '') ? this.#kept(PICTURES, name, home) : null; }
}
