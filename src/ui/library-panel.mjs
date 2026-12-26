// The library (issue #158): a floating glass panel with the pages that were visited or the files
// that were downloaded, by day, with a search over them. What is in it comes from its views
// (library-views.mjs). It reads and draws a part at a time as it is scrolled, reads nothing
// before it is opened and lets go of all of it when it closes.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { FloatingPanel } from './floating-panel.mjs';
import { RowList } from './row-list.mjs';
import { EmptyNote } from './empty-note.mjs';
import { softEdges } from './soft-edges.mjs';
import { EndWatch } from './end-watch.mjs';
import { FileDrag } from './file-drag.mjs';
import { RowGlide } from './row-glide.mjs';
import { Menu } from './menu.mjs';

const TYPING_MS = 90;       // after the last key, until it searches
const AHEAD = '600px';      // how far before its end the next part is read

export class LibraryPanel {
  #views; #root;
  #panel;
  #view = null;
  #left = null;             // the view that was shown before
  #days = new Map();        // a day's start -> { el, rows }
  #off = null;
  #typing = 0;
  #end = null;              // an EndWatch while it is open
  #menu = null;
  #glide;
  #searching = false;       // what comes is another list, not one that changed

  // views: { id: view }, in the order of their tabs.
  constructor({ views, motion, root }) {
    this.#views = views;
    this.#root = root;
    this.tabs = Object.values(views).map(v => h('button', { class: 'vt-lib-tab', type: 'button', role: 'tab', title: v.name, 'aria-label': v.name, 'data-view': v.id, onclick: () => this.#choose(v.id) }, icon(v.glyph), h('span', { text: v.name })));
    this.searchEl = h('input', { class: 'vt-marks-search', type: 'text', spellcheck: 'false', autocomplete: 'off' });
    this.moreBtn = h('button', { class: 'vt-tool-icon', type: 'button', title: 'Clear and more', 'aria-label': 'Clear and more', 'aria-haspopup': 'menu', onclick: () => this.#openBelow(this.moreBtn, this.#view.choices()) }, icon('more'));
    this.empty = new EmptyNote();
    this.endEl = h('div', { class: 'vt-lib-end' });
    this.bodyEl = h('div', { class: 'vt-lib-body', role: 'tabpanel' }, this.endEl);
    softEdges(this.bodyEl);
    this.el = h('div', { class: 'vt-library vt-glass', role: 'dialog', tabindex: '-1', hidden: true },
      h('div', { class: 'vt-lib-head' },
        h('div', { class: 'vt-lib-tabs', role: 'tablist', 'aria-label': 'Lists' }, this.tabs), h('div', { class: 'vt-marks-bar' }, icon('search'), this.searchEl), this.moreBtn,
        h('button', { class: 'vt-tool-icon', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => this.close() }, icon('close'))),
      this.empty.el, this.bodyEl);
    this.#panel = new FloatingPanel(this.el, motion, {
      close: () => this.close({ restore: false }),
      escape: e => this.#onEscape(e),
      holds: target => !!target.closest('.vt-menu'),
      gone: () => this.#clear(),
    });
    this.#glide = new RowGlide({ area: this.bodyEl, rows: '.vt-list-row', motion });
    new FileDrag(this.el, { take: (target, data) => this.#take(target, data), gone: () => this.close({ restore: false }) });

    this.searchEl.addEventListener('input', () => {
      clearTimeout(this.#typing);
      this.#typing = setTimeout(() => this.#search(this.searchEl.value), TYPING_MS);
    });
    this.searchEl.addEventListener('keydown', e => this.#onSearchKey(e));
    this.bodyEl.addEventListener('keydown', e => this.#onRowKey(e));
    this.bodyEl.addEventListener('contextmenu', e => this.#onContextMenu(e));
    root.append(this.el);
  }

  get isOpen() { return this.#panel.isOpen; }
  get view() { return this.#view?.id ?? null; }

  // Asked for again, the same view closes and the other one takes its place.
  toggle(id, options) {
    if (this.isOpen && this.view === id) this.close();
    else this.open(id, options);
  }

  // from: the element it was asked for from, which it grows out of.
  async open(id, { from = null } = {}) {
    const wasOpen = this.isOpen;
    if (!wasOpen) this.#panel.open();
    await this.#choose(id);
    if (wasOpen || !this.isOpen) return;
    this.#panel.show(from);
    this.searchEl.focus();
    this.#end = new EndWatch({ end: this.endEl, root: this.bodyEl, ahead: AHEAD, onNear: () => this.#view?.list.more() });
  }

  close(options) {
    if (!this.isOpen) return;
    this.#leaveView();
    this.#end?.stop();
    this.#end = null;
    this.#panel.close(options);
  }

  // ---- What it shows

  #choose(id) {
    if (this.view === id) return null;
    this.#leaveView();
    this.#clear();
    const view = this.#view = this.#views[id];
    this.el.setAttribute('aria-label', view.name);
    this.searchEl.placeholder = view.find;
    this.searchEl.setAttribute('aria-label', view.find);
    this.searchEl.value = '';
    this.moreBtn.hidden = !view.choices;
    for (const tab of this.tabs) tab.setAttribute('aria-selected', String(tab.dataset.view === id));
    const offs = [view.list.on('change', () => this.#render()), view.list.on('move', () => view.top?.draw())];
    this.#off = () => { for (const off of offs) off(); };
    if (view.bar) this.empty.el.before(view.bar);
    if (view.foot) this.bodyEl.after(view.foot);
    if (view.top) this.bodyEl.prepend(view.top.el);
    view.start?.();
    return this.#search('');
  }

  #leaveView() {
    clearTimeout(this.#typing);
    this.#off?.();
    this.#off = null;
    this.#view?.stop?.();
    this.#left = this.#view;
    this.#view = null;
  }

  // What the last view brought along goes with its rows: on closing, once the panel is out of sight.
  #clear() {
    for (const el of [this.#left?.bar, this.#left?.foot, this.#left?.top?.el]) el?.remove();
    this.#left = null;
    for (const { el } of this.#days.values()) el.remove();
    this.#days.clear();
    this.empty.hide();
  }

  async #search(query) {
    const { list } = this.#view;
    this.#searching = true;
    await list.search(query).catch(e => console.error('Vitre library:', e));
    if (this.#view?.list === list && list.query === query.trim()) this.bodyEl.scrollTop = 0;
  }

  #render() {
    const { list, row, ofDay, glyph, empty, top, glides } = this.#view, held = this.#heldRow(), added = [];
    if (glides && !this.#searching) this.#glide.hold(); else this.#glide.drop();
    top?.draw();
    const starts = new Set(list.days.map(d => d.start));
    for (const [start, { el }] of this.#days) if (!starts.has(start)) { el.remove(); this.#days.delete(start); }
    let at = top ? top.el.nextElementSibling : this.bodyEl.firstElementChild;
    for (const day of list.days) {
      let shown = this.#days.get(day.start);
      if (!shown) this.#days.set(day.start, shown = this.#makeDay(day, ofDay));
      added.push(...shown.rows.set(day.items, row));
      if (shown.clear) shown.clear.hidden = !!list.query;   // it is about the whole day, not what matches
      if (shown.el === at) at = at.nextElementSibling;
      else this.bodyEl.insertBefore(shown.el, at);
    }
    if (glides && !this.#searching) for (const el of added) this.#glide.arrive(el);
    this.#searching = false;
    if (!list.isEmpty || !list.ended) this.empty.hide();
    else if (list.query) this.empty.show('search', `Nothing matches \u201c${list.query}\u201d.`);
    else this.empty.show(glyph, empty);
    this.#giveBack(held);
    if (!list.ended) this.#end?.again();
  }

  #makeDay(day, ofDay) {
    const rows = new RowList(), { label, title, ask } = ofDay?.(day) ?? {};
    const clear = ask ? h('button', { class: 'vt-lib-clear', type: 'button', title, 'aria-label': title, 'aria-haspopup': 'menu', onclick: () => this.#openBelow(clear, ask), text: label }) : null;
    rows.el.setAttribute('aria-label', day.label);
    const el = h('section', { class: 'vt-lib-day' },
      h('div', { class: 'vt-lib-date' }, h('h3', { text: day.label }), clear),
      rows.el);
    return { el, rows, clear };
  }

  // ---- The keyboard

  get #rows() { return [...this.bodyEl.querySelectorAll('.vt-list-main')]; }

  // The row with the focus. When it goes, the focus goes to the one in its place.
  #heldRow() { return this.#rows.findIndex(r => r.parentElement.contains(this.el.ownerDocument.activeElement)); }
  #giveBack(at) {
    if (at < 0 || this.bodyEl.contains(this.el.ownerDocument.activeElement)) return;
    const rows = this.#rows;
    (rows[Math.min(at, rows.length - 1)] ?? this.searchEl).focus();
  }

  #onSearchKey(e) {
    const first = this.#rows[0];
    if (e.key === 'ArrowDown') first?.focus();
    else if (e.key === 'Enter' && this.searchEl.value.trim()) first?.click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  #onRowKey(e) {
    const rows = this.#rows, at = rows.indexOf(e.target);
    if (at < 0) return;
    const act = {
      ArrowDown: () => rows[at + 1]?.focus(),
      ArrowUp: () => (rows[at - 1] ?? this.searchEl).focus(),
      Home: () => rows[0].focus(),
      End: () => rows.at(-1).focus(),
      Delete: () => this.#view.removing(this.#itemAt(e.target)),
    }[e.key];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  }

  // Out of a search first, then away.
  #onEscape(e) {
    if (this.#menu?.isOpen) return;
    e.preventDefault();
    e.stopPropagation();
    if (!this.searchEl.value) { this.close(); return; }
    this.searchEl.value = '';
    this.#search('');
    this.searchEl.focus();
  }

  // ---- Menus

  #itemAt(target) {
    for (const { rows } of this.#days.values()) { const item = rows.itemAt(target); if (item) return item; }
    return this.#view?.top?.itemAt(target) ?? null;
  }

  // Puts what a row stands for into a drag. Returns its tile, or null.
  #take(target, data) {
    const item = this.#itemAt(target);
    return item && this.#view.drag?.(item, data) ? target.closest('.vt-list-row').querySelector('.vt-list-tile') : null;
  }

  #onContextMenu(e) {
    e.preventDefault();
    const item = this.#itemAt(e.target);
    if (!item) return;
    const row = e.target.closest('.vt-list-row').firstElementChild, box = row.getBoundingClientRect();
    const byKey = !e.clientX && !e.clientY;
    this.#openMenu(this.#view.menu(item), byKey ? box.left + 40 : e.clientX, byKey ? box.bottom : e.clientY, row);
  }

  #openBelow(button, items) {
    const box = button.getBoundingClientRect();
    this.#openMenu(items, box.right, box.bottom + 6, button, { before: true });
  }

  // An entry with something to ask first opens that in its place.
  #openMenu(items, x, y, returnFocus, options) {
    const asked = items.map(it => (it?.ask ? { ...it, run: () => this.#openMenu(it.ask, x, y, returnFocus, options) } : it));
    (this.#menu ??= new Menu(this.#root)).open(asked, x, y, { returnFocus, label: this.#view.name, ...options });
  }

  dispose() {
    this.close({ restore: false });
    this.#panel.dispose();
    this.el.remove();
  }
}
