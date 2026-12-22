// Vitre's icons (issue #59): the pack they are drawn from, an SVG of one's own for any of them,
// a pack as a file to keep or to share, and the icons that were given to sites.

import { h } from './dom.mjs';
import { ICON_NAMES, icon, iconInPack } from './icon.mjs';
import { iconTile } from './site-icon.mjs';
import { Popover } from './popover.mjs';
import { RowList } from './row-list.mjs';
import { PACKS, iconNameOf } from '../core/icon-packs.mjs';
import { readSvg } from '../core/svg-icon.mjs';

const EXAMPLES = ['home', 'bookmark', 'extensions', 'gear'];   // what a pack is shown by
const HINT = 'Press an icon to use your own SVG for it.';
const PACK_NAME = 'vitre-icons.json';

const count = (n, name) => `${n} ${name}${n === 1 ? '' : 's'}`;

export class IconPanel {
  #icons; #settings; #files; #popover; #unsubscribe;
  #sites = new RowList();

  // icons: the IconSet. files: the host's file dialogs; without them there are only the packs.
  constructor({ icons, settings, files = null, motion, root }) {
    this.#icons = icons;
    this.#settings = settings;
    this.#files = files?.openIcons ? files : null;
    this.packs = Object.entries(PACKS).map(([pack, name]) => {
      const tile = h('span', { class: 'vt-ip-examples' });
      const input = h('input', { type: 'radio', name: 'vt-ip-pack', value: pack, 'aria-label': name, onchange: () => settings.set('appearance.iconPack', pack) });
      return { pack, tile, input, el: h('label', { class: 'vt-ip-pack' }, input, tile, h('span', { text: name })) };
    });
    this.gridEl = h('div', { class: 'vt-ip-grid', role: 'group', 'aria-label': 'Vitre\u2019s icons', onclick: e => { const button = e.target.closest('button'); if (button) this.#press(button.dataset.name); } },
      ICON_NAMES.map(name => h('button', { type: 'button', class: 'vt-ip-icon', 'data-name': name }, icon(name))));
    this.noteEl = h('p', { class: 'vt-ip-note', role: 'status' });
    const button = (text, title, onclick) => h('button', { class: 'vt-st-btn', type: 'button', text, title, onclick });
    this.resetBtn = button('Put back', 'Use only Vitre\u2019s own icons', () => this.#putAllBack());
    this.saveBtn = button('Save', 'Save these icons as a pack to keep or to share', () => this.#try(() => this.#save()));
    this.ownEl = h('div', { class: 'vt-ip-own' }, this.gridEl, h('div', { class: 'vt-ip-foot' }, this.noteEl, this.resetBtn, this.saveBtn,
      button('Open', 'Open an icon pack, or SVG files named after the icons they are for', () => this.#try(() => this.#open()))));
    this.sitesEl = h('div', { class: 'vt-ip-sites' }, h('h3', { class: 'vt-ip-heading', text: 'Icons you gave to sites' }), this.#sites.el);
    this.el = h('div', { class: 'vt-ip', 'aria-label': 'Icons' },
      h('div', { class: 'vt-ip-packs', role: 'radiogroup', 'aria-label': 'Icon pack' }, this.packs.map(({ el }) => el)),
      this.#files ? this.ownEl : null, this.sitesEl);
    root.append(this.el);
    this.#popover = new Popover({ el: this.el, motion });
    this.#unsubscribe = icons.on('change', () => { if (this.isOpen) this.#show(); });
  }

  get isOpen() { return this.#popover.isOpen; }

  // anchor: the button it was asked for from.
  async toggle(anchor) {
    if (this.isOpen) { this.#popover.close(); return; }
    await this.#icons.load();
    for (const { pack, tile } of this.packs) if (!tile.firstChild) tile.append(...EXAMPLES.map(name => iconInPack(name, pack)));
    this.#note(HINT);
    this.#show();
    this.#popover.open(anchor);
    this.packs.find(({ input }) => input.checked).input.focus();
  }

  #show() {
    const icons = this.#icons;
    for (const { pack, input } of this.packs) input.checked = pack === icons.pack;
    for (const button of this.gridEl.children) {
      const { name } = button.dataset, own = icons.isOwn(name);
      button.classList.toggle('vt-on', own);
      button.title = own ? `${name}: press to put Vitre\u2019s back` : name;
      button.setAttribute('aria-label', button.title);
    }
    this.resetBtn.hidden = !icons.hasOwn;
    const { sites } = icons;
    this.sitesEl.hidden = !sites.length;
    this.#sites.set(sites.map(([site, value]) => ({ id: site, value })), ({ id: site, value }) => ({
      tile: () => iconTile({ url: `https://${site}/` }), look: value, name: site,
      actions: [{ icon: 'close', label: 'Give it its own icon back', run: () => icons.giveSite(site, null) }],
    }));
  }

  #press(name) {
    this.#try(async () => {
      if (this.#icons.isOwn(name)) { await this.#icons.setOwn({ [name]: null }); this.#note(HINT); return; }
      const text = await this.#files.openSvg();
      if (!text) return;
      await this.#icons.setOwn({ [name]: readSvg(text) });
      this.#note('Press it again to put Vitre\u2019s back.');
    });
  }

  #putAllBack() {
    this.#icons.setOwn(Object.fromEntries(ICON_NAMES.map(name => [name, null])));
    this.#note(HINT);
  }

  async #save() {
    if (await this.#files.save(PACK_NAME, `${JSON.stringify(this.#icons.toFile(), null, 1)}\n`)) this.#note('Saved.');
  }

  // One pack, or SVG files that say by their name which icon they are for.
  async #open() {
    const files = await this.#files.openIcons();
    if (!files.length) return;
    const pack = files.find(({ name }) => /\.json$/i.test(name));
    if (pack) {
      const left = await this.#icons.openFile(parsed(pack.text));
      this.#note(left ? `Opened, without ${count(left, 'icon')} that will not do.` : 'Opened.');
      return;
    }
    const own = {}, left = [];
    for (const { name: file, text } of files) {
      const name = iconNameOf(file, ICON_NAMES);
      if (name) own[name] = readSvg(text); else left.push(file);
    }
    await this.#icons.setOwn(own);
    this.#note(left.length ? `No icon is called ${left[0]}. Point at one to see its name.` : `${count(files.length, 'icon')} changed.`);
  }

  async #try(work) {
    try { await work(); } catch (e) { this.#note(e?.reason ?? 'That did not work.'); }
  }

  #note(text) { this.noteEl.textContent = text; }

  dispose() {
    this.#unsubscribe();
    this.#popover.dispose();
  }
}

function parsed(text) {
  try { return JSON.parse(text); } catch { return null; }   // which is not a pack
}
