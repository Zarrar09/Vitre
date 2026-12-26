// Puts the picked cursors in place (issue #168): draws every shape of the look once, as files,
// and hands them to the host, which has the system draw them. So a cursor costs what the
// system's own does, and pages get it too. A page that sets its own cursor keeps that.

import { CURSOR_PIXELS, CURSOR_SIZES, encodeCursor } from '../core/cursors.mjs';
import { CURSOR_SHAPES } from './cursor-shapes.mjs';
import { drawCursor, usesAccent } from './cursor-looks.mjs';

// Part of the files' name: count up when a drawing changes, so that what is kept is drawn again.
const DRAWING = 1;

export class CursorSet {
  #settings; #cursors; #unsubs; #doc;
  #last = Promise.resolve();   // one change at a time: each clears away the files of the one before

  // cursors: the host's { current, use(name, draw), clear(), resize(px) }, draw() giving a Map of
  // a CSS cursor's name to its .cur bytes.
  constructor({ settings, cursors, doc }) {
    this.#settings = settings;
    this.#cursors = cursors;
    this.#doc = doc;
    this.#unsubs = [
      settings.on('appearance.cursor', () => this.apply()),
      settings.on('appearance.accent', () => this.apply()),
      settings.on('appearance.cursorSize', () => this.#resize()),
    ];
    this.apply();
  }

  // Resolves once the cursors of the settings are in place.
  apply() {
    this.#last = this.#last.then(() => this.#place()).catch(e => console.error('Vitre: the cursors could not be kept', e));
    return this.#last;
  }

  async #place() {
    const look = this.#settings.get('appearance.cursor');
    if (look === 'system') return this.#cursors.clear();
    const accent = usesAccent(look) ? this.#settings.get('appearance.accent') : '';
    const name = [look, accent.slice(1), DRAWING].filter(Boolean).join('-');
    this.#resize();
    if (this.#cursors.current !== name) await this.#cursors.use(name, () => this.#draw(look, accent));
  }

  #resize() { this.#cursors.resize(CURSOR_SIZES[this.#settings.get('appearance.cursorSize')]); }

  #draw(look, accent) {
    const canvas = this.#doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return new Map(CURSOR_SHAPES.map(shape => [shape, encodeCursor(CURSOR_PIXELS.map(px => {
      canvas.width = canvas.height = px;      // also clears it
      const hot = drawCursor(ctx, { look, shape, px, accent });
      return { size: px, hot, data: ctx.getImageData(0, 0, px, px).data };
    }))]));
  }

  dispose() { for (const off of this.#unsubs) off(); }
}
