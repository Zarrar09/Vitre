// The files Vitre asks for and keeps: settings that are saved and opened, the photo behind the
// glass and the profile picture.

// Each is a folder in the profile, and what its files are called.
const BACKGROUNDS = 'vitre-backgrounds', BACKGROUND_NAME = /^background-\d+\.(jpg|png|webp|avif)$/;
const PICTURES = 'vitre-pictures', PICTURE_NAME = /^picture-\d+\.webp$/;
const PICTURE_SIZE = 128;
const MAX_PHOTO = 40 * 1024 * 1024;
const refuse = reason => Object.assign(new Error(reason), { reason });

// Native save and open dialogs. A download link or file input in the browser chrome is not
// a reliable way to move files, so settings export and import go through nsIFilePicker.
export class FirefoxFiles {
  #win;

  constructor(win) { this.#win = win; }

  async #pick(mode, name) {
    const win = this.#win;
    const Ci = win.Ci ?? win.Components.interfaces;
    const Cc = win.Cc ?? win.Components.classes;
    const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
    const save = mode === 'save';
    fp.init(win.browsingContext, save ? 'Save Vitre file' : 'Open Vitre file', save ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen);
    fp.appendFilter('JSON', '*.json');
    if (name) fp.defaultString = name;
    const result = await new Promise(resolve => fp.open(resolve));
    return result === Ci.nsIFilePicker.returnCancel ? null : fp.file.path;
  }

  // Resolves to true when written, false when the dialog was cancelled.
  async save(name, text) {
    const path = await this.#pick('save', name);
    if (!path) return false;
    await this.#win.IOUtils.writeUTF8(path, text);
    return true;
  }

  // Resolves to the file text, or null when the dialog was cancelled.
  async open() {
    const path = await this.#pick('open');
    return path ? this.#win.IOUtils.readUTF8(path) : null;
  }

  // Asks for a photo. Resolves to its { path, ext }, or null when the dialog was cancelled;
  // throws with a message to show when the file will not do.
  async #photo(title) {
    const win = this.#win;
    const Ci = win.Ci ?? win.Components.interfaces;
    const Cc = win.Cc ?? win.Components.classes;
    const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
    fp.init(win.browsingContext, title, Ci.nsIFilePicker.modeOpen);
    fp.appendFilter('Photos', '*.jpg; *.jpeg; *.png; *.webp; *.avif');
    const result = await new Promise(resolve => fp.open(resolve));
    if (result === Ci.nsIFilePicker.returnCancel) return null;
    const { path } = fp.file;
    const ext = path.match(/\.(jpe?g|png|webp|avif)$/i)?.[1].toLowerCase().replace('jpeg', 'jpg');
    if (!ext) throw refuse('Use a JPEG, PNG, WebP or AVIF photo');
    if ((await win.IOUtils.stat(path)).size > MAX_PHOTO) throw refuse('That photo is over 40 MB');
    return { path, ext };
  }

  // Keeps a file in a folder of the profile, as the only one there. write(target) puts it there.
  async #keep(folder, name, write) {
    const { IOUtils, PathUtils } = this.#win;
    const dir = PathUtils.join(PathUtils.profileDir, folder);
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    const target = PathUtils.join(dir, name);
    await write(target);
    for (const old of await IOUtils.getChildren(dir)) if (old !== target) await IOUtils.remove(old).catch(() => {});
    return name;
  }

  #kept(folder, name) {
    const { PathUtils } = this.#win;
    return PathUtils.toFileURI(PathUtils.join(PathUtils.profileDir, folder, name));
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
    const photo = await this.#photo('Choose your picture');
    if (!photo) return null;
    const win = this.#win;
    const bitmap = await win.createImageBitmap(new win.Blob([await win.IOUtils.read(photo.path)])).catch(() => { throw refuse('That file could not be read as a photo'); });
    const { width, height } = bitmap, side = Math.min(width, height);
    const canvas = new win.OffscreenCanvas(PICTURE_SIZE, PICTURE_SIZE), ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (width - side) / 2, (height - side) / 2, side, side, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
    bitmap.close();
    const small = await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer();
    return this.#keep(PICTURES, `picture-${Date.now()}.webp`, target => win.IOUtils.write(target, new win.Uint8Array(small)));
  }

  // The address of a photo pickPicture kept, or null for anything else.
  pictureUrl(name) { return PICTURE_NAME.test(name ?? '') ? this.#kept(PICTURES, name) : null; }
}
