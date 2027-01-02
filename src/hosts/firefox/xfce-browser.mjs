// Vitre as the browser that XFCE opens links with (core/xfce-browser.mjs).

import { withXfceChoice, xfceChoice, xfceHelper } from '../../core/xfce-browser.mjs';
import { homeFolder } from './home-folders.mjs';

export class FirefoxXfceBrowser {
  #win; #id; #helper;

  static supportedBy(win) {
    const { Services } = win;
    return Services.appinfo.OS === 'Linux' && Services.env.get('XDG_CURRENT_DESKTOP').split(':').includes('XFCE');
  }

  // app: { id, name, program, icon }, as the entry in the app menu has them.
  constructor(win, app) {
    this.#win = win;
    this.#id = app.id;
    this.#helper = xfceHelper(app);
  }

  get #choice() { return this.#win.PathUtils.join(homeFolder(this.#win, 'config'), 'xfce4', 'helpers.rc'); }
  get #place() { return this.#win.PathUtils.join(homeFolder(this.#win, 'data'), 'xfce4', 'helpers', `${this.#id}.desktop`); }

  async isChosen() {
    return xfceChoice(await this.#read(this.#choice)) === this.#id && await this.#read(this.#place) === this.#helper;
  }

  // The file comes first, or the choice would lead nowhere for a moment.
  async choose() {
    await this.#write(this.#place, this.#helper);
    await this.#write(this.#choice, withXfceChoice(await this.#read(this.#choice), this.#id));
  }

  async #read(path) {
    const { IOUtils } = this.#win;
    return await IOUtils.exists(path) ? IOUtils.readUTF8(path) : null;
  }

  async #write(path, text) {
    const { IOUtils, PathUtils } = this.#win;
    await IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true });
    await IOUtils.writeUTF8(path, text, { tmpPath: `${path}.part` });
  }
}
