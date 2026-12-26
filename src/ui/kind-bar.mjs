// Which kind of files a list shows (issue #363): all of them, or only one kind, picked with a press.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

const ALL = { id: null, name: 'All' };

export class KindBar {
  #buttons;

  // kinds: [{ id, name }], the id is the icon's name too. onPick(id): null for all of them.
  constructor({ kinds, onPick }) {
    this.#buttons = new Map([ALL, ...kinds].map(({ id, name }) => [id, h('button', { class: 'vt-kind', type: 'button', 'aria-pressed': 'false', onclick: () => onPick(id) }, id && icon(id), h('span', { text: name }))]));
    this.el = h('div', { class: 'vt-kinds', role: 'group', 'aria-label': 'Kind of file' }, ...this.#buttons.values());
  }

  set(kind) { for (const [id, button] of this.#buttons) button.setAttribute('aria-pressed', String(id === kind)); }
}
