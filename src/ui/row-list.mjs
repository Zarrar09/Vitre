// A list of rows, each a button with a tile, a name and a line under it, which may carry small
// buttons at its end: the notch's cards (list-card.mjs) and the library. Rows are kept by id, so
// a list that changes while it is open keeps the pointer and the keyboard where they are.

import { h } from './dom.mjs';
import { softEdges } from './soft-edges.mjs';
import { icon } from './icon.mjs';

export class RowList {
  #rows = new Map();

  constructor() {
    this.el = h('div', { class: 'vt-list' });
    softEdges(this.el);
  }

  // items: anything with an id. describe(item) gives its row, and is asked again only for another
  // object than before:
  //   { tile, look, name, line, aside, part, badge, title, state, run, aux, actions }
  //   tile() draws what stands before the name, again only when look changes; aside is a word at
  //   the end; part is how far along it is, 0 to 1, or undefined for no bar; run(button) is a
  //   click and aux() one with Ctrl or the middle button; actions: [{ icon, label, run }].
  set(items, describe = item => item) {
    const { el } = this, keep = new Set(items.map(i => i.id));
    for (const [id, row] of this.#rows) if (!keep.has(id)) { row.el.remove(); this.#rows.delete(id); }
    items.forEach((item, i) => {
      let row = this.#rows.get(item.id);
      if (!row) this.#rows.set(item.id, row = createRow(item.id));
      if (row.item !== item) { row.item = item; row.update(describe(item)); }
      if (el.children[i] !== row.el) el.insertBefore(row.el, el.children[i] ?? null);
    });
  }

  // The item of the row that an element is in, or null.
  itemAt(target) {
    const el = target.closest?.('.vt-list-row');
    return [...this.#rows.values()].find(row => row.el === el)?.item ?? null;
  }
}

function createRow(id) {
  const tile = h('span', { class: 'vt-list-tile' });
  const name = h('span', { class: 'vt-list-name', dir: 'auto' });
  const line = h('span', { class: 'vt-list-line' });
  const fill = h('span', { class: 'vt-tool-bar-fill' });
  const bar = h('span', { class: 'vt-tool-bar', hidden: true }, fill);
  const badge = h('span', { class: 'vt-list-badge', hidden: true });
  const aside = h('span', { class: 'vt-list-aside', hidden: true });
  const main = h('button', { type: 'button', class: 'vt-list-main' }, tile, h('span', { class: 'vt-list-text' }, name, line, bar), badge, aside);
  const ends = h('span', { class: 'vt-list-ends' });
  const el = h('div', { class: 'vt-list-row', 'data-id': id }, main, ends);
  let shown = null;
  main.addEventListener('click', e => { e.stopPropagation(); if (shown.aux && (e.ctrlKey || e.metaKey)) shown.aux(); else shown.run?.(main); });
  main.addEventListener('auxclick', e => { if (e.button === 1) shown.aux?.(); });
  return {
    el,
    item: null,
    update(row) {
      if (!shown || shown.look !== row.look) tile.replaceChildren(row.tile());
      name.textContent = row.name;
      line.textContent = row.line ?? '';
      line.hidden = !row.line;
      bar.hidden = row.part === undefined;
      if (!bar.hidden) fill.style.transform = `scaleX(${row.part})`;
      badge.textContent = row.badge ?? '';
      badge.hidden = !row.badge;
      aside.textContent = row.aside ?? '';
      aside.hidden = !row.aside;
      main.title = row.title ?? row.name;
      main.setAttribute('aria-disabled', String(!row.run));
      el.dataset.state = row.state ?? '';
      const actions = row.actions ?? [];
      if (shown?.actions?.map(a => a.label).join() !== actions.map(a => a.label).join()) {
        ends.replaceChildren(...actions.map((a, i) => h('button', { type: 'button', class: 'vt-tool-icon', title: a.label, 'aria-label': `${a.label}: ${row.name}`, onclick: e => { e.stopPropagation(); shown.actions[i].run(); } }, icon(a.icon))));
      }
      shown = { ...row, actions };
    },
  };
}
