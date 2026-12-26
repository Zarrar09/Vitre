// A card of the notch that holds a list: the latest files (issue #156) and the extensions
// (issue #159).

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { RowList } from './row-list.mjs';

const WIDTH = 320;

// Returns { el, width, set(items, describe), itemAt(element) }, the last two as in row-list.mjs.
export function listCard({ name, glyph, empty, more }) {
  const list = new RowList();
  const note = h('div', { class: 'vt-tool-sub vt-list-empty', hidden: true, text: empty });
  const el = h('div', { class: 'vt-tool vt-tool-list' },
    h('div', { class: 'vt-tool-head' }, icon(glyph), h('span', { text: name }),
      h('button', { type: 'button', class: 'vt-list-more', title: more.title, onclick: e => { e.stopPropagation(); more.run(); } }, h('span', { text: more.label }), icon('chevron'))),
    list.el, note);
  return {
    el,
    width: WIDTH,
    itemAt: target => list.itemAt(target),
    set(items, describe) {
      list.set(items, describe);
      list.el.hidden = !items.length;
      note.hidden = !!items.length;
    },
  };
}
