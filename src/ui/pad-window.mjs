// The pad (issue #112): a window over the page to write and draw in, with pages and no files to
// save. This is what the rest of Vitre opens and closes; it puts together the window
// (floating-window.mjs), the sheet, the tray, the clipboard and the keys. Nothing of it is made
// before it is opened once, and it lets go of its pages and canvases when it closes.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { FloatingWindow } from './floating-window.mjs';
import { Menu } from './menu.mjs';
import { PadSheet } from './pad-sheet.mjs';
import { PadTray } from './pad-tray.mjs';
import { PadClipboard } from './pad-clipboard.mjs';
import { PAPERS, Pad } from '../core/pad.mjs';
import { PadKit } from '../core/pad-kit.mjs';
import { Emitter } from '../core/emitter.mjs';
import { SHEET, boundsOfAll } from '../core/ink.mjs';

const PLACE_KEY = 'state.padPlace';
const HOLDER_KEY = 'state.padIn';     // the window that has the pad open: they share its pages
const NOTE_KEY = 'state.notchNote';   // the short note the notch had before there was a pad
const FIRST = { w: 580, h: 860 }, MIN = { w: 460, h: 380 };
const MARGIN = 48, SPACE = 28;        // on the sheet: around text put on it, and above it
const PAPER_NAMES = { plain: 'Plain paper', lines: 'Lined paper', squares: 'Squared paper', dots: 'Dotted paper' };

export class PadWindow {
  #root; #motion; #prefs; #store; #settings; #mac;
  #id = Math.random().toString(36).slice(2);
  #events = new Emitter('place');
  #pad = null;
  #window = null;
  #returnTo = null;
  #menu = null;
  #unsubs = [];
  #dark;
  el = null;                // made when it is first opened

  // store: a DocumentHost for the pages.
  constructor({ root, motion, prefs, settings, store, platform }) {
    this.#root = root;
    this.#motion = motion;
    this.#prefs = prefs;
    this.#settings = settings;
    this.#store = store;
    this.#mac = platform === 'mac';
    if (store.shared) this.#unsubs.push(prefs.on(HOLDER_KEY, id => { if (id !== this.#id) this.close(); }));
  }

  get isOpen() { return !!this.#pad; }
  // fn(box | null): where it is each time it moves, and null once it goes.
  onPlace(fn) { return this.#events.on('place', fn); }

  toggle(options) { return this.isOpen ? this.close() : this.open(options); }

  // from: the element it was asked for from, which it grows out of.
  async open({ from = null } = {}) {
    if (this.isOpen) return;
    if (!this.el) this.#build();
    // Another window that has it open puts what is on it away first.
    if (this.#store.shared) this.#prefs.set(HOLDER_KEY, this.#id);
    this.#returnTo = this.el.ownerDocument.activeElement;
    const pad = this.#pad = new Pad({ store: this.#store, first: () => {
      const text = this.#prefs.get(NOTE_KEY, '');
      return text ? [this.sheet.textItem({ text, x: MARGIN, y: MARGIN })] : [];
    } });
    pad.on('change', () => this.#update());
    this.#window.open(from);
    this.sheet.show(pad);
    this.sheet.readColours(this.tray.colours);
    this.sheet.el.focus({ preventScroll: true });
    await pad.open();
  }

  // Puts words on the page under what is there, or on a new page when they do not fit, and
  // opens the pad for it.
  async write(text) {
    await this.open();
    const pad = this.#pad;
    if (!pad) return;   // closed again before its page was read
    this.sheet.endWriting();
    let item = this.sheet.textItem({ text: text.trim(), x: MARGIN, y: pad.items.length ? boundsOfAll(pad.items).b + SPACE : MARGIN });
    if (pad.items.length && item.y + item.h > SHEET.h) {
      await pad.newPage();
      item = { ...item, y: MARGIN };
    }
    pad.add(item);
    this.bodyEl.scrollTop = (item.y - MARGIN) * this.sheet.scale;
  }

  async close() {
    if (!this.isOpen) return;
    this.sheet.endWriting();
    const kept = this.#pad.flush(), active = this.el.ownerDocument.activeElement;
    this.#pad = null;
    if (this.el.contains(active)) { this.#returnTo?.focus?.(); if (this.el.contains(this.el.ownerDocument.activeElement)) active.blur(); }
    this.#returnTo = null;
    await this.#window.close();
    if (!this.isOpen) this.sheet.show(null);
    await kept;
  }

  // ---- What it is made of

  #build() {
    const button = (glyph, name, run, more = {}) => h('button', { class: 'vt-tool-icon', type: 'button', title: name, 'aria-label': name, onclick: run, ...more }, icon(glyph));
    this.backBtn = button('chevron', 'Previous page', () => this.#go(-1), { 'data-back': '' });
    this.onBtn = button('chevron', 'Next page', () => this.#go(1));
    this.placeEl = h('span', { class: 'vt-pad-place', 'aria-live': 'polite' });
    this.newBtn = button('plus', 'New page', () => { this.sheet.endWriting(); this.#pad.newPage(); });
    this.undoBtn = button('undo', 'Undo', () => this.#undo());
    this.redoBtn = button('redo', 'Do again', () => this.#redo());
    this.moreBtn = button('more', 'Paper and more', () => this.#openBelow(this.#choices()), { 'aria-haspopup': 'menu' });
    this.headEl = h('div', { class: 'vt-pad-head' }, h('h2', { text: 'Notes' }),
      h('div', { class: 'vt-pad-pages' }, this.backBtn, this.placeEl, this.onBtn), this.newBtn,
      h('i', { class: 'vt-pad-rule' }), this.undoBtn, this.redoBtn, this.moreBtn, button('close', 'Close', () => this.close()));
    this.kit = new PadKit({ prefs: this.#prefs });
    this.sheet = new PadSheet({ kit: this.kit, actions: { copy: () => this.#copy(), remove: () => this.#remove() } });
    this.tray = new PadTray({ kit: this.kit });
    this.clipboard = new PadClipboard(this.sheet);
    this.bodyEl = h('div', { class: 'vt-pad-body' }, this.sheet.el);
    this.el = h('div', { class: 'vt-pad', role: 'dialog', 'aria-label': 'Notes', tabindex: '-1', hidden: true }, this.headEl, this.bodyEl, this.tray.el);
    this.#root.append(this.el);
    this.#window = new FloatingWindow({ el: this.el, head: this.headEl, motion: this.#motion, min: MIN, first: FIRST,
      place: { get: () => this.#prefs.get(PLACE_KEY, null), set: box => this.#prefs.set(PLACE_KEY, box) },
      onMove: box => this.#events.emit('place', box) });
    this.el.addEventListener('keydown', e => this.#onKey(e));

    const win = this.el.ownerDocument.defaultView, recolour = () => { if (this.isOpen) this.sheet.readColours(this.tray.colours); };
    this.#dark = win.matchMedia('(prefers-color-scheme: dark)');
    this.#dark.addEventListener('change', recolour);
    this.#unsubs.push(this.#settings.on('*', ({ key }) => { if (key.startsWith('appearance.')) recolour(); }),
      () => this.#dark.removeEventListener('change', recolour));
  }

  #update() {
    const pad = this.#pad;
    if (!pad) return;
    const { at, count } = pad.place;
    this.headEl.toggleAttribute('data-pages', count > 1);
    this.placeEl.textContent = `${at + 1} of ${count}`;
    this.backBtn.disabled = !at;
    this.onBtn.disabled = at === count - 1;
    this.undoBtn.disabled = !pad.canUndo;
    this.redoBtn.disabled = !pad.canRedo;
  }

  // ---- What it does

  async #go(step) {
    this.sheet.endWriting();
    const { place } = this.#pad;
    await this.#pad.go(place.at + step);
    this.bodyEl.scrollTop = 0;
  }
  #undo() { this.sheet.endWriting(); this.#pad.undo(); }
  #redo() { this.sheet.endWriting(); this.#pad.redo(); }

  get #paper() { return this.el.ownerDocument.defaultView.getComputedStyle(this.sheet.el).backgroundColor; }
  #copy(items = this.sheet.chosen) { return this.clipboard.copy(items, this.#paper).catch(e => console.error('Vitre: the pad could not copy', e)); }
  #remove() {
    const { chosen } = this.sheet;
    if (chosen.length) this.#pad.change(this.#pad.items.filter(i => !chosen.includes(i)));
  }
  async #paste() { this.#choose(await this.clipboard.paste()); }
  // What was pasted can be moved right away.
  #choose(items) {
    if (!items.length) return;
    this.kit.pick('select');
    this.sheet.choose(items);
  }

  #choices() {
    const pad = this.#pad, { at, count } = pad.place;
    return [
      ...PAPERS.map(paper => ({ label: PAPER_NAMES[paper], checked: pad.paper === paper, run: () => pad.setPaper(paper) })), 'separator',
      { label: 'Copy the page', disabled: !pad.items.length, run: () => this.#copy(pad.items) },
      { label: 'Clear the page', disabled: !pad.items.length, run: () => pad.change([]) },   // which can be undone
      count > 1 ? { label: 'Delete the page', run: () => this.#openBelow([{ label: `Delete page ${at + 1} for good`, run: () => pad.removePage() }, { label: 'Keep it' }]) } : null,
    ];
  }
  #openBelow(items) {
    this.sheet.endWriting();
    this.#menu ??= new Menu(this.#root);
    const box = this.moreBtn.getBoundingClientRect();
    this.#menu.open(items, box.right, box.bottom + 6, { returnFocus: this.moreBtn, label: 'Paper and more', before: true });
  }

  #onKey(e) {
    if (e.target.localName === 'textarea') {
      if (e.key !== 'Escape') return;   // its own keys: it is a text like any other
      this.sheet.endWriting();
      this.sheet.el.focus({ preventScroll: true });
    } else if (!this.#runKey(e)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  #runKey(e) {
    const { sheet } = this, key = e.key.toLowerCase();
    if ((this.#mac ? e.metaKey : e.ctrlKey) && !e.altKey) {
      const run = {
        z: () => (e.shiftKey ? this.#redo() : this.#undo()), y: () => this.#redo(),
        c: () => this.#copy(), x: () => { this.#copy(); this.#remove(); }, v: () => this.#paste(), a: () => this.#choose(this.#pad.items),
      }[key];
      run?.();
      return !!run;
    }
    if (key === 'escape') { if (sheet.chosen.length) sheet.choose([]); else this.close(); return true; }
    if ((key === 'delete' || key === 'backspace') && sheet.chosen.length) { this.#remove(); return true; }
    return false;
  }

  dispose() {
    if (this.isOpen) { this.sheet.endWriting(); this.#pad.flush(); }
    this.#window?.dispose();
    this.sheet?.dispose();
    this.tray?.dispose();
    for (const off of this.#unsubs) off();
  }
}
