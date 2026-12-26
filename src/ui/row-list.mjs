// A list of rows, each a button with a tile, a name and a line under it, which may carry small
// buttons at its end: the notch's cards (list-card.mjs) and the library. Rows are kept by id, so
// a list that changes while it is open keeps the pointer and the keyboard where they are.

import { h, setAttr } from './dom.mjs';
import { softEdges } from './soft-edges.mjs';
import { icon } from './icon.mjs';
import { speedShape } from './speed-shape.mjs';

export class RowList {
  #rows = new Map();

  constructor() {
    this.el = h('div', { class: 'vt-list' });
    softEdges(this.el);
  }

  // items: anything with an id. describe(item) gives its row, and is asked again only for another
  // object than before:
  //   { tile, look, name, line, aside, trail, part, badge, title, state, run, aux, drags, actions }
  //   tile() draws what stands before the name, again only when look changes; aside is a word at
  //   the end; trail, a SpeedTrail, is drawn behind it up to part (speed-shape.mjs); run(button) is
  //   a click and aux() one with Ctrl or the middle button; drags: it can be dragged away;
  //   actions: [{ icon, label, run, key, on, quiet }], key the same for two that take each other's
  //   place, on for one that is or is not, quiet for one that shows only while the pointer is on
  //   the row.
  // Returns the rows that were not there before, as elements.
  set(items, describe = item => item) {
    const { el } = this, keep = new Set(items.map(i => i.id)), added = [];
    for (const [id, row] of this.#rows) if (!keep.has(id)) { row.el.remove(); this.#rows.delete(id); }
    items.forEach((item, i) => {
      let row = this.#rows.get(item.id);
      if (!row) { this.#rows.set(item.id, row = createRow(item.id)); added.push(row.el); }
      if (row.item !== item) { row.item = item; row.update(describe(item)); }
      if (el.children[i] !== row.el) el.insertBefore(row.el, el.children[i] ?? null);
    });
    return added;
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
  const badge = h('span', { class: 'vt-list-badge', hidden: true });
  const aside = h('span', { class: 'vt-list-aside', hidden: true });
  const main = h('button', { type: 'button', class: 'vt-list-main' }, tile, h('span', { class: 'vt-list-text' }, name, line), badge, aside);
  const ends = h('span', { class: 'vt-list-ends' });
  const el = h('div', { class: 'vt-list-row', 'data-id': id }, main, ends);
  let shown = null, shape = null;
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
      if (row.trail && !shape) el.prepend((shape = speedShape()).el);
      if (!row.trail && shape) { shape.el.remove(); shape = null; }
      shape?.set(row.trail, row.part);
      badge.textContent = row.badge ?? '';
      badge.hidden = !row.badge;
      aside.textContent = row.aside ?? '';
      aside.hidden = !row.aside;
      main.title = row.title ?? row.name;
      main.setAttribute('aria-disabled', String(!row.run));
      el.dataset.state = row.state ?? '';
      el.draggable = !!row.drags;
      const actions = row.actions ?? [];
      setButtons(ends, actions, row.name, key => shown.actions.find(action => keyOf(action) === key).run());
      shown = { ...row, actions };
    },
  };
}

const keyOf = ({ key, label }) => key ?? label;

// Buttons are kept by their key, so that one that comes to stand for something else, as Pause and Go
// on, has the focus and the pointer still, and none ever turns into its neighbour under a finger.
function setButtons(el, actions, name, run) {
  const had = new Map([...el.children].map(button => [button.dataset.key, button]));
  actions.forEach((action, i) => {
    const key = keyOf(action), { label, on, quiet } = action;
    let button = had.get(key);
    had.delete(key);
    button ??= h('button', { type: 'button', class: 'vt-tool-icon', 'data-key': key, onclick: e => { e.stopPropagation(); run(key); } });
    if (button.title !== label) {
      button.title = label;
      button.replaceChildren(icon(action.icon));
    }
    setAttr(button, 'aria-label', `${label}: ${name}`);
    setAttr(button, 'aria-pressed', on === undefined ? null : String(on));
    button.toggleAttribute('data-quiet', !!quiet);
    if (el.children[i] !== button) el.insertBefore(button, el.children[i] ?? null);
  });
  for (const button of had.values()) button.remove();
}
