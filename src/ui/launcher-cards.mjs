// The launcher as an overview: a card for each tab with a picture of its page.
//
// The pictures are drawn once the panel has sprung open, one at a time whenever the window has
// nothing better to do, those in view first, so that opening stays smooth (issue #48). Each lives in its card and goes when the launcher closes. An unloaded tab keeps
// its icon: drawing it would mean loading it again.

import { gridLayout } from '../core/layout.mjs';
import { PanelLook } from './launcher-list.mjs';

// In CSS pixels, with launcher.css.
const GRID = { card: { width: 188, height: 144 }, gap: 12, padding: 14, across: 4, most: 3 };
const PICTURE = { width: 176, height: 102 };
const IDLE_WAIT_MS = 120;   // a picture waits for a quiet moment this long at most
const XHTML = 'http://www.w3.org/1999/xhtml';

export class CardsLook extends PanelLook {
  #preview;
  #items = [];
  #drawing = false;
  #opening = false;        // the panel is still springing open

  // preview(id, canvas): draws a tab's page, and resolves to whether it could; or null.
  constructor(parts, { preview, ...rest }) {
    super(parts, rest);
    this.#preview = preview;
  }

  measure(where) { return gridLayout({ ...GRID, ...where }); }

  place(items, where) {
    super.place(items, where);
    this.parts.stage.style.setProperty('--vt-ln-cols', String(this.box.cols));
    this.#items = items;
    this.#draw();
  }

  key(name, i, count) {
    const { cols } = this.box;
    switch (name) {
      case 'ArrowRight': return (i + 1) % count;
      case 'ArrowLeft': return (i - 1 + count) % count;
      case 'ArrowDown': return Math.min(count - 1, i + cols);
      case 'ArrowUp': return i < cols ? i : i - cols;
      default: return null;
    }
  }

  scrolled() { this.#draw(); }

  async enter(items) {
    this.#opening = true;
    await super.enter(items);
    this.#opening = false;
    this.#draw();
  }

  leave() {
    this.#items = [];
    return super.leave();
  }

  async #draw() {
    if (!this.#preview || this.#drawing) return;
    this.#drawing = true;
    try {
      while (this.#next()) {
        await this.#quiet();
        const el = this.#next();   // what is in view may have changed meanwhile
        if (el) await this.#drawOne(el);
      }
    } finally {
      this.#drawing = false;
    }
  }

  #quiet() {
    const win = this.parts.stage.ownerDocument.defaultView;
    return new Promise(done => (win.requestIdleCallback ? win.requestIdleCallback(done, { timeout: IDLE_WAIT_MS }) : done()));
  }

  // The first card in view, or a row away from it, that has no picture yet. Vitre's home needs none:
  // launcher.css knows what it looks like.
  #next() {
    if (this.#opening) return null;
    const { stage } = this.parts;
    const top = stage.scrollTop - GRID.card.height, bottom = stage.scrollTop + stage.clientHeight + GRID.card.height;
    return this.#items.find(el => !el.dataset.picture && !('home' in el.dataset) && el.offsetTop + el.offsetHeight > top && el.offsetTop < bottom);
  }

  async #drawOne(el) {
    el.dataset.picture = 'pending';
    const doc = el.ownerDocument, dpr = doc.defaultView.devicePixelRatio || 1;
    const canvas = doc.createElementNS(XHTML, 'canvas');
    canvas.width = Math.round(PICTURE.width * dpr);
    canvas.height = Math.round(PICTURE.height * dpr);
    const drawn = await this.#preview(el.dataset.id, canvas).catch(() => false);
    el.dataset.picture = drawn ? 'drawn' : 'none';
    if (!drawn || !el.isConnected) return;
    el.querySelector('.vt-ln-page').append(canvas);
    this.motion.animate(canvas, [{ opacity: 0 }, { opacity: 1 }], { spring: 'gentle' });
  }
}
