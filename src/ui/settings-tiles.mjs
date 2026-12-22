// The first screen of the settings (issue #56): a tile for each page, with a picture of how it is
// set, its name and what is on it.

import { h } from './dom.mjs';
import { PICTURES } from './settings-pictures.mjs';

// open(id, tile): shows a page. state(): what the pictures are drawn from (settings-pictures.mjs).
// Gives the screen, update(), which draws the pictures again, and tileOf(id).
export function settingsTiles({ pages, open, state }) {
  const tiles = new Map(pages.map(({ id, label, about }) => {
    const picture = h('span', { class: 'vt-st-tile-picture', 'aria-hidden': 'true' });
    const el = h('button', { class: 'vt-st-tile', type: 'button', 'data-tile': id, onclick: () => open(id, el) },
      picture, h('span', { class: 'vt-st-tile-name', text: label }), h('span', { class: 'vt-st-tile-about', text: about }));
    return [id, { el, picture }];
  }));
  return {
    el: h('div', { class: 'vt-st-tiles' }, ...[...tiles.values()].map(tile => tile.el)),
    update() {
      const now = state();
      for (const [id, { picture }] of tiles) picture.replaceChildren(PICTURES[id](now));
    },
    tileOf: id => tiles.get(id)?.el ?? null,
  };
}
