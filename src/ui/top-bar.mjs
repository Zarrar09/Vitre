// A slim bar across the top of the window, as a tiling desktop has (issue #51). It is off unless
// asked for, and then nothing of it is made. Either it is always there, and the host makes room
// for it above the page, or it comes in over the page from the top edge (edge-reveal.mjs).
//
//   data-vt-topbar="always" | "auto"      on the targets, while there is a bar
//   data-vt-topbar-has="spaces clock ..."  the items it shows

import { h } from './dom.mjs';
import { EdgeReveal } from './edge-reveal.mjs';
import { placeGlass } from './glass-align.mjs';
import { Menu } from './menu.mjs';
import { TOP_BAR_ITEMS } from './top-bar-items.mjs';
import { readItems, sidesOf } from '../core/top-bar.mjs';

export class TopBar {
  #settings; #motion; #targets; #parts;
  #reveal = null;
  #itemOffs = [];     // what the items on it follow
  #off; #moved;
  #menu = null;       // made when an item first opens one

  // targets: the elements that say there is a bar. parts: what the items need (top-bar-items.mjs).
  constructor({ root, targets, settings, motion, parts }) {
    this.#settings = settings;
    this.#motion = motion;
    this.#targets = targets;
    this.#parts = parts;
    this.el = h('div', { class: 'vt-topbar vt-glass', role: 'group', 'aria-label': 'Top bar', onmousedown: e => e.preventDefault() });   // the keys stay with the page
    root.append(this.el);
    const { ResizeObserver } = root.ownerDocument.defaultView;
    this.#moved = new ResizeObserver(() => placeGlass(this.el));   // it makes way for the sidebar
    this.#moved.observe(this.el);
    this.#off = settings.on('layout.topBarItems', () => this.#fill());
    this.#fill();
  }

  // hides: it only comes in when it is asked for.
  place({ hides }) {
    for (const el of this.#targets) el.dataset.vtTopbar = hides ? 'auto' : 'always';
    if (hides) this.#reveal ??= new EdgeReveal({ el: this.el, motion: this.#motion, held: () => !!this.#menu?.isOpen });
    else { this.#reveal?.dispose(); this.#reveal = null; }
  }

  #fill() {
    this.#empty();
    const sides = sidesOf(readItems(this.#settings.get('layout.topBarItems')));
    const bar = {
      ...this.#parts,
      menu: (...args) => (this.#menu ??= new Menu(this.el.parentElement)).open(...args),
      follow: (source, update) => { this.#itemOffs.push(source.on('change', update)); update(); },
      until: stop => this.#itemOffs.push(stop),
    };
    this.el.replaceChildren(...Object.entries(sides).map(([side, names]) =>
      h('div', { class: 'vt-bar-side', 'data-side': side }, ...names.map(name => TOP_BAR_ITEMS[name](bar)))));
    for (const el of this.#targets) el.dataset.vtTopbarHas = Object.values(sides).flat().join(' ');
  }

  #empty() {
    for (const off of this.#itemOffs) off();
    this.#itemOffs = [];
  }

  dispose() {
    this.#off();
    this.#moved.disconnect();
    this.#empty();
    this.#reveal?.dispose();
    this.#menu?.dispose();
    this.el.remove();
    for (const el of this.#targets) { delete el.dataset.vtTopbar; delete el.dataset.vtTopbarHas; }
  }
}
