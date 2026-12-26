// What a list says while there is nothing in it: a sign for what belongs there, and a line of text.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

export class EmptyNote {
  #glyph = null;

  constructor() {
    this.text = h('p');
    this.el = h('div', { class: 'vt-empty', hidden: true }, this.text);
  }

  // glyph: an icon's name.
  show(glyph, text) {
    if (glyph !== this.#glyph) {
      this.#glyph = glyph;
      this.el.replaceChildren(h('span', { class: 'vt-empty-sign' }, icon(glyph)), this.text);
    }
    this.text.textContent = text;
    this.el.hidden = false;
  }

  hide() { this.el.hidden = true; }
}
