// Which icons the window draws (issue #59): the pack that is chosen, icons of someone's own in
// place of some, and the ones given to sites. It keeps them, and has every icon on screen follow.
//
// They are kept as two documents, and not as settings, since a drawing is long. A pref says when
// they were last written, so other windows read them again and a profile without any reads none.

import { Emitter } from '../core/emitter.mjs';
import { packFile, readPackFile } from '../core/icon-packs.mjs';
import { cleanGiven } from '../core/given-icons.mjs';
import { ICON_NAMES, loadFilled, setIcons } from './icon.mjs';
import { redrawSiteIcons, setGivenIcons } from './site-icon.mjs';

const PACK = 'appearance.iconPack';
const WRITTEN = 'state.iconsWritten';
const OWN = 'own', SITES = 'sites';   // the documents

export class IconSet extends Emitter {
  #settings; #prefs; #store; #doc; #unsubs; #written; #hasFilled = false;
  #own = {};           // icon name -> drawing
  #sites = new Map();  // site -> what given-icons.mjs says it may be

  // store: the documents they are kept in. ready is over once the icons are as they should be.
  constructor({ settings, prefs, store, doc }) {
    super('change');
    this.#settings = settings;
    this.#prefs = prefs;
    this.#store = store;
    this.#doc = doc;
    this.#unsubs = [
      settings.on(PACK, () => this.#drawOwn()),
      prefs.on(WRITTEN, when => { if (when !== this.#written) this.#read(when); }),
    ];
    this.ready = this.#read(prefs.get(WRITTEN));
  }

  get pack() { return this.#settings.get(PACK); }
  isOwn(name) { return Object.hasOwn(this.#own, name); }
  get hasOwn() { return Object.keys(this.#own).length > 0; }

  // Puts drawings in place of Vitre's icons, by name; null puts Vitre's own back.
  async setOwn(drawings) {
    const own = { ...this.#own, ...drawings };
    for (const name of Object.keys(own)) if (!own[name]) delete own[name];
    this.#own = own;
    this.#write(OWN, own);
    await this.#drawOwn();
  }

  // The icons as a file to share, and the other way round: opens one, and says how many icons in
  // it were of no use.
  toFile() { return packFile({ pack: this.pack, own: this.#own }); }
  async openFile(data) {
    const { pack, own, left } = readPackFile(data, ICON_NAMES);
    this.#own = {};
    this.#settings.set(PACK, pack);
    await this.setOwn(own);
    return left;
  }

  // The icons given to sites, as [site, value].
  get sites() { return [...this.#sites]; }
  ofSite(site) { return this.#sites.get(site) ?? ''; }

  // value: an emoji, initials, a photo or a drawing; nothing gives the site its own icon back.
  giveSite(site, value) {
    if (value) this.#sites.set(site, value); else this.#sites.delete(site);
    this.#write(SITES, Object.fromEntries(this.#sites));
    this.#drawSites();
  }

  // The filled drawings, which the choice of a pack shows too.
  async load() {
    if (this.#hasFilled) return;
    await loadFilled();
    this.#hasFilled = true;
  }

  async #read(when) {
    this.#written = when;
    if (when) {
      const [own, sites] = await Promise.all([this.#store.read(OWN), this.#store.read(SITES)]);
      this.#own = readPackFile(packFile({ pack: this.pack, own }), ICON_NAMES).own;
      this.#sites = cleanGiven(sites);
      this.#drawSites();
    }
    if (when || this.pack !== 'outline') await this.#drawOwn();
  }

  #write(name, value) {
    this.#store.write(name, value).catch(e => console.error('Vitre: could not keep the icons', e));
    this.#written = Date.now();
    this.#prefs.set(WRITTEN, this.#written);
  }

  async #drawOwn() {
    const { pack } = this;
    if (pack !== 'outline') await this.load();
    if (pack !== this.pack) return;   // chosen again by now
    setIcons({ pack, own: this.#own }, this.#doc);
    redrawSiteIcons(this.#doc);       // a start page has the search icon
    this.emit('change');
  }

  #drawSites() {
    setGivenIcons(this.#sites, this.#doc);
    this.emit('change');
  }

  dispose() { for (const unsub of this.#unsubs) unsub(); }
}
