// Where downloaded files go (issue #363): the folder with the room that is left on its disk, a press
// to open it, and the way to another one.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { sizeText } from '../core/downloads.mjs';

export class FolderBar {
  #downloads;

  // downloads: a DownloadHost with folder(). leave(): closes the panel it is in.
  constructor({ downloads, leave }) {
    this.#downloads = downloads;
    this.name = h('span', { class: 'vt-folder-name' });
    this.room = h('span', { class: 'vt-folder-room' });
    this.asks = h('input', { type: 'checkbox', role: 'switch', class: 'vt-st-switch', onchange: () => { downloads.askEachTime(this.asks.checked); this.read(); } });
    this.el = h('div', { class: 'vt-folder' },
      h('button', { class: 'vt-folder-open', type: 'button', title: 'Open the folder', onclick: () => { leave(); downloads.openFolder(); } }, icon('folder'), this.name, this.room),
      h('label', { class: 'vt-folder-asks', title: 'Ask where to save each file' }, h('span', { text: 'Ask each time' }), this.asks),
      h('button', { class: 'vt-tool-btn vt-folder-change', type: 'button', onclick: () => this.#change(), text: 'Change folder' }));
  }

  async read() {
    const { name, path, free, asks } = await this.#downloads.folder();
    this.name.textContent = name;
    this.name.parentElement.title = `Open ${path}`;
    this.room.textContent = free === null ? '' : `${sizeText(free)} free`;
    this.asks.checked = asks;
  }

  async #change() { if (await this.#downloads.chooseFolder()) this.read(); }
}
