// A card of the notch that holds a list: the latest files (issue #156) and the extensions
// (issue #159). Each row is a button with a tile, a name and a line under it, and may carry
// small buttons at its end. Rows are kept by id, so a list that changes while it is open keeps
// the pointer and the keyboard where they are.

import { h, icon } from './dom.mjs';

const WIDTH = 320;

// items: the rows, as { id, tile, look, name, line, part, badge, title, state, run, actions }.
//   tile() draws what stands before the name, again only when look changes; part is how far
//   along it is, 0 to 1, or undefined for no bar; actions: [{ icon, label, run }].
// Returns { el, width, set(items) }.
export function listCard({ name, glyph, empty, more }) {
  const list = h('div', { class: 'vt-list' });
  const note = h('div', { class: 'vt-tool-sub vt-list-empty', hidden: true, text: empty });
  const el = h('div', { class: 'vt-tool vt-tool-list' },
    h('div', { class: 'vt-tool-head' }, icon(glyph), h('span', { text: name }),
      h('button', { type: 'button', class: 'vt-list-more', title: more.title, onclick: e => { e.stopPropagation(); more.run(); } }, h('span', { text: more.label }), icon('chevron'))),
    list, note);
  const rows = new Map();
  return {
    el,
    width: WIDTH,
    set(items) {
      const keep = new Set(items.map(i => i.id));
      for (const [id, row] of rows) if (!keep.has(id)) { row.el.remove(); rows.delete(id); }
      items.forEach((item, i) => {
        let row = rows.get(item.id);
        if (!row) rows.set(item.id, row = createRow());
        row.update(item);
        if (list.children[i] !== row.el) list.insertBefore(row.el, list.children[i] ?? null);
      });
      list.hidden = !items.length;
      note.hidden = !!items.length;
    },
  };
}

function createRow() {
  const tile = h('span', { class: 'vt-list-tile' });
  const name = h('span', { class: 'vt-list-name' });
  const line = h('span', { class: 'vt-list-line' });
  const fill = h('span', { class: 'vt-tool-bar-fill' });
  const bar = h('span', { class: 'vt-tool-bar', hidden: true }, fill);
  const badge = h('span', { class: 'vt-list-badge', hidden: true });
  const main = h('button', { type: 'button', class: 'vt-list-main' }, tile, h('span', { class: 'vt-list-text' }, name, line, bar), badge);
  const ends = h('span', { class: 'vt-list-ends' });
  const el = h('div', { class: 'vt-list-row' }, main, ends);
  let shown = null;
  main.addEventListener('click', e => { e.stopPropagation(); shown.run?.(main); });
  return {
    el,
    update(item) {
      if (shown?.look !== item.look) tile.replaceChildren(item.tile());
      name.textContent = item.name;
      line.textContent = item.line ?? '';
      line.hidden = !item.line;
      bar.hidden = item.part === undefined;
      if (!bar.hidden) fill.style.transform = `scaleX(${item.part})`;
      badge.textContent = item.badge ?? '';
      badge.hidden = !item.badge;
      main.title = item.title ?? item.name;
      main.setAttribute('aria-disabled', String(!item.run));
      el.dataset.state = item.state ?? '';
      const actions = item.actions ?? [];
      if (shown?.actions?.map(a => a.label).join() !== actions.map(a => a.label).join()) {
        ends.replaceChildren(...actions.map((a, i) => h('button', { type: 'button', class: 'vt-tool-icon', title: a.label, 'aria-label': `${a.label}: ${item.name}`, onclick: e => { e.stopPropagation(); shown.actions[i].run(); } }, icon(a.icon))));
      }
      shown = { ...item, actions };
    },
  };
}
