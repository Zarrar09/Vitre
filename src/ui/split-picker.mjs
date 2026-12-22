// Splitting the window (issue #49) as a tiling desktop does: the pages on screen keep their
// tiles, and the new one asks what goes there. Typing narrows the open tabs; Enter, or a click,
// puts one in. With every place taken it asks in the active tile, whose page then steps out.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { iconTile } from './site-icon.mjs';
import { siteOf } from '../core/address.mjs';
import { rankTabs } from '../core/fuzzy.mjs';
import { tileCells, gridArea, gridTracks } from '../core/tiles.mjs';

// The tabs that can go in, the ones used last first, or those that match what is typed.
// taken: the ids that are on screen already.
export function splitChoices(tabs, taken, query = '') {
  const free = tabs.filter(t => !taken.includes(t.id));
  return query.trim() ? rankTabs(query, free).map(r => r.tab) : free.sort((a, b) => b.lastAccessed - a.lastAccessed);
}

// The places while it asks: the cells, and which one is asking.
export function askingPlace({ count, index, stacked, most }) {
  const full = count >= most;
  return { cells: tileCells(full ? count : count + 1, stacked), asking: full ? index : count };
}

export class SplitPicker {
  #model; #tabs; #motion;
  #id = null; #taken = []; #rows = []; #at = -1; #back = null;

  // tabs: the host's tabs.
  constructor({ root, model, tabs, motion }) {
    this.#model = model;
    this.#tabs = tabs;
    this.#motion = motion;
    this.input = h('input', { class: 'vt-marks-search', type: 'text', placeholder: 'What goes here?', 'aria-label': 'Find a tab for this tile', spellcheck: 'false' });
    this.list = h('div', { class: 'vt-list vt-split-list', role: 'listbox', 'aria-label': 'Open tabs' });
    this.panel = h('div', { class: 'vt-split-ask vt-glass' }, h('div', { class: 'vt-marks-bar' }, icon('search'), this.input), this.list);
    this.el = h('div', { class: 'vt-split', role: 'dialog', 'aria-label': 'Split the window', hidden: true });
    this.input.addEventListener('input', () => this.#fill());
    this.el.addEventListener('keydown', e => this.#onKey(e));
    this.el.addEventListener('pointerdown', e => { if (!this.panel.contains(e.target)) this.close(); });
    root.append(this.el);
  }

  get isOpen() { return !this.el.hidden; }

  // id: the tab to put another one beside.
  open(id) {
    if (this.isOpen) return;
    const { ids, layout, most } = this.#tabs.splitOf(id);
    this.#id = id;
    this.#taken = ids;
    this.#back = this.el.ownerDocument.activeElement;
    this.#place(ids, layout, most);
    this.input.value = '';
    this.el.hidden = false;
    this.#fill();
    this.input.focus();
    this.#motion?.animate(this.panel, [{ opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1 }], { spring: 'snappy' });
  }

  close({ restore = true } = {}) {
    if (!this.isOpen) return;
    this.el.hidden = true;
    this.list.replaceChildren();
    this.#rows = [];
    if (restore) this.#back?.focus?.();
    this.#back = null;
  }

  #place(ids, { x, y, stacked }, most) {
    const { cells, asking } = askingPlace({ count: ids.length, index: ids.indexOf(this.#id), stacked, most });
    this.el.style.gridTemplate = `${gridTracks(y)} / ${gridTracks(x)}`;
    this.el.replaceChildren(...cells.map((cell, i) => {
      const el = i === asking ? this.panel : h('div', { class: 'vt-split-keep' });
      el.style.gridArea = gridArea(cell);
      return el;
    }));
  }

  #fill() {
    const typed = this.input.value.trim();
    const choices = splitChoices(this.#model.list(), this.#taken, typed);
    this.#rows = [
      ...(typed ? [] : [this.#row(null, icon('plus'), 'New tab')]),
      ...choices.map(t => this.#row(t.id, iconTile(t), t.title || t.url, siteOf(t.url))),
    ];
    this.list.replaceChildren(...this.#rows.map(r => r.el));
    if (!this.#rows.length) this.list.append(h('div', { class: 'vt-tool-sub vt-list-empty', text: 'No open tab matches.' }));
    // The tab used last is the likely one, and it comes after New tab.
    this.#at = -1;
    this.#mark(!typed && choices.length ? 1 : 0);
  }

  #row(id, tile, name, site = '') {
    const el = h('div', { class: 'vt-list-row' },
      h('button', { type: 'button', class: 'vt-list-main', role: 'option', tabindex: '-1', onclick: () => this.#pick(id) },
        h('span', { class: 'vt-list-tile' }, tile),
        h('span', { class: 'vt-list-text' },
          h('span', { class: 'vt-list-name', dir: 'auto', text: name }),
          site ? h('span', { class: 'vt-list-line', text: site }) : null)));
    el.addEventListener('pointermove', () => this.#mark(this.#rows.findIndex(r => r.el === el)));
    return { el, id };
  }

  #mark(n) {
    if (n === this.#at || !this.#rows[n]) return;
    this.#rows[this.#at]?.el.classList.remove('vt-on');
    this.#at = n;
    const { el } = this.#rows[n];
    el.classList.add('vt-on');
    el.scrollIntoView?.({ block: 'nearest' });
  }

  #pick(other) {
    const id = this.#id;
    this.close({ restore: false });
    this.#tabs.split(id, other);
  }

  #onKey(e) {
    e.stopPropagation();
    const count = this.#rows.length;
    const run = {
      Escape: () => this.close(),
      Enter: () => { if (this.#rows[this.#at]) this.#pick(this.#rows[this.#at].id); },
      ArrowDown: () => { if (count) this.#mark((this.#at + 1) % count); },
      ArrowUp: () => { if (count) this.#mark((this.#at - 1 + count) % count); },
      Tab: () => {},   // the list is reached with the arrows, so focus stays in the box
    }[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  }

  dispose() { this.close({ restore: false }); this.el.remove(); }
}
