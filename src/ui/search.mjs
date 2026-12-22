// The search launcher (issue #52): one search across open tabs, bookmarks and history,
// laid out as a grid of large tiles like an app launcher, or as a list. The text field
// keeps focus the whole time. The arrow keys move the highlight, which screen readers
// follow through aria-activedescendant, Enter opens it and Escape closes the launcher.

import { h, icon, letterIcon } from './dom.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { shortAddress } from '../core/address.mjs';
import { SEARCH_GROUPS } from '../core/search.mjs';

// The signs that keep to one group (src/core/search.mjs), said once nothing is typed.
const HINT = 'Start with * for bookmarks, % for open tabs or ^ for history';
const SCOPES = {
  bookmarks: { icon: 'bookmark', ask: 'Type to find a bookmark' },
  tabs: { icon: 'tabs', ask: 'No open tabs' },
  history: { icon: 'history', ask: 'Type to find a page you have been to' },
};

let launchers = 0;

export class SearchLauncher {
  #search; #settings; #motion; #root; #actions;
  #el = null; #items = []; #index = 0; #restoreFocus = null; #unsubs = [];
  isOpen = false;

  // search: a Search (src/core/search.mjs).
  // actions: { activate(tabId), open(url, { background }) }
  constructor({ search, settings, motion, root, actions }) {
    this.#search = search;
    this.#settings = settings;
    this.#motion = motion;
    this.#root = root;
    this.#actions = actions;
    this.#unsubs.push(settings.on('search.layout', () => this.#applyLayout()));
  }

  get items() { return this.#items; }
  get selected() { return this.#items[this.#index] ?? null; }

  #build() {
    const id = `vt-sr-${++launchers}`;
    this.list = h('div', { class: 'vt-sr-results', role: 'listbox', id: `${id}-list`, 'aria-label': 'Results' });
    this.input = h('input', {
      class: 'vt-sr-input', type: 'search', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'Search tabs, bookmarks and history', 'aria-label': 'Search tabs, bookmarks and history',
      role: 'combobox', 'aria-expanded': 'true', 'aria-autocomplete': 'list', 'aria-controls': this.list.id,
      oninput: () => this.#run(), onkeydown: e => this.#onKey(e),
    });
    this.status = h('div', { class: 'vt-sr-status', role: 'status', 'aria-live': 'polite' });
    this.panel = h('div', { class: 'vt-sr-panel vt-glass', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search' },
      this.bar = h('div', { class: 'vt-sr-bar' }, icon('search'), this.input),
      this.list,
      this.status);
    this.#el = h('div', { class: 'vt-search', hidden: true },
      h('div', { class: 'vt-sr-backdrop', onclick: () => this.close() }),
      this.panel);
    // Results never take focus, so typing can go on after a click.
    this.list.addEventListener('mousedown', e => e.preventDefault());
    this.list.addEventListener('click', e => {
      const item = e.target.closest('.vt-sr-item');
      if (item) this.#openAt(Number(item.dataset.index), { background: e.ctrlKey || e.metaKey });
    });
    this.list.addEventListener('auxclick', e => {
      const item = e.button === 1 && e.target.closest('.vt-sr-item');
      if (item) { e.preventDefault(); this.#openAt(Number(item.dataset.index), { background: true }); }
    });
    this.#root.append(this.#el);
    this.#applyLayout();
  }

  #applyLayout() {
    if (this.#el) this.#el.dataset.layout = this.#settings.get('search.layout');
  }

  open() {
    if (!this.#el) this.#build();
    if (this.isOpen) return;
    this.isOpen = true;
    this.#restoreFocus = this.#root.ownerDocument.activeElement;
    this.#el.hidden = false;
    this.input.value = '';
    this.#run();
    this.#motion.animate(this.panel, [{ opacity: 0, transform: 'translateY(-10px) scale(0.98)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
    this.input.focus();
  }

  // restore: give focus back to where it was. Not wanted after opening a result, which
  // moves focus to the page.
  async close({ restore = true } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.#search.cancel();
    if (!restore) this.input.blur();
    await this.#motion.animate(this.panel, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy', fill: 'forwards' });
    if (this.isOpen) return;
    this.panel.getAnimations?.().forEach(a => a.cancel());
    this.#el.hidden = true;
    this.list.replaceChildren();
    this.#items = [];
    if (restore) this.#restoreFocus?.focus?.();
    this.#restoreFocus = null;
  }

  toggle() { return this.isOpen ? this.close() : this.open(); }

  #run() {
    this.#index = 0;
    this.#search.query(this.input.value, results => {
      if (this.isOpen) this.#render(results);
    });
  }

  // The sign in front of the field is that of the group being searched.
  #showScope(scope) {
    if ((this.bar.dataset.scope ?? null) === scope) return;
    if (scope) this.bar.dataset.scope = scope; else delete this.bar.dataset.scope;
    this.bar.querySelector('.vt-svg').replaceWith(icon(SCOPES[scope]?.icon ?? 'search'));
  }

  // Rebuilds the results. There are a few dozen at most, so this stays within a frame.
  #render(results) {
    const groups = SEARCH_GROUPS.map(([key, label]) => [label, results[key]]).filter(([, list]) => list.length);
    this.#items = groups.flatMap(([, list]) => list);
    if (this.#index >= this.#items.length) this.#index = 0;
    let i = 0;
    this.list.replaceChildren(...groups.map(([label, list]) => h('section', { class: 'vt-sr-group', role: 'group', 'aria-label': label },
      h('h3', { class: 'vt-sr-heading', text: label, 'aria-hidden': 'true' }),
      h('div', { class: 'vt-sr-items' }, list.map(item => this.#itemEl(item, i++))))));
    this.#showScope(results.scope);
    this.status.textContent = results.pending ? '' : this.#say(results);
    this.#highlight();
  }

  #say({ query, scope }) {
    const count = this.#items.length;
    if (!query && !scope) return HINT;
    if (count) return `${count} ${count === 1 ? 'result' : 'results'}`;
    return query ? 'No matches' : SCOPES[scope].ask;
  }

  #itemEl(item, i) {
    const img = h('img', { class: 'vt-sr-icon', alt: '', draggable: 'false' });
    showSiteIcon(img, item.icon || letterIcon(item));
    return h('div', {
      class: 'vt-sr-item', role: 'option', id: `${this.list.id}-${i}`, 'data-index': String(i), 'data-kind': item.kind,
      'aria-selected': 'false', title: `${item.title}\n${item.url}`,
    },
    img,
    h('span', { class: 'vt-sr-title' }, marked(item.title, item.indices)),
    h('span', { class: 'vt-sr-url', text: shortAddress(item.url) }));
  }

  #highlight() {
    const els = this.list.querySelectorAll('.vt-sr-item');
    els.forEach((el, i) => {
      const on = i === this.#index;
      el.classList.toggle('vt-selected', on);
      el.setAttribute('aria-selected', String(on));
    });
    const current = els[this.#index];
    if (current) {
      this.input.setAttribute('aria-activedescendant', current.id);
      current.scrollIntoView?.({ block: 'nearest' });
    } else {
      this.input.removeAttribute('aria-activedescendant');
    }
  }

  #select(i) {
    if (i < 0 || i >= this.#items.length) return;
    this.#index = i;
    this.#highlight();
  }

  // Up and down go to the nearest result in the row above or below, so the same keys work
  // in the grid, where each group has its own rows, and in the list.
  #moveRow(dir) {
    const els = [...this.list.querySelectorAll('.vt-sr-item')];
    const cur = els[this.#index]?.getBoundingClientRect();
    if (!cur) return;
    const boxes = els.map(el => el.getBoundingClientRect());
    const ahead = boxes.map((b, i) => ({ b, i })).filter(({ b }) => (dir > 0 ? b.top >= cur.bottom - 1 : b.bottom <= cur.top + 1));
    if (!ahead.length) return;
    const rowTop = dir > 0 ? Math.min(...ahead.map(({ b }) => b.top)) : Math.max(...ahead.map(({ b }) => b.top));
    const cx = cur.left + cur.width / 2;
    const best = ahead.filter(({ b }) => Math.abs(b.top - rowTop) < 2)
      .reduce((x, y) => (Math.abs(y.b.left + y.b.width / 2 - cx) < Math.abs(x.b.left + x.b.width / 2 - cx) ? y : x));
    this.#select(best.i);
  }

  #onKey(e) {
    const grid = this.#settings.get('search.layout') === 'grid';
    let handled = true;
    switch (e.key) {
      case 'ArrowDown': this.#moveRow(1); break;
      case 'ArrowUp': this.#moveRow(-1); break;
      // In the grid the arrows move between tiles; in the list they move the caret.
      case 'ArrowRight': if (grid) this.#select(this.#index + 1); else handled = false; break;
      case 'ArrowLeft': if (grid) this.#select(this.#index - 1); else handled = false; break;
      case 'Tab': this.#select(this.#index + (e.shiftKey ? -1 : 1)); break;
      case 'Enter': this.#openAt(this.#index, { background: e.shiftKey }); break;
      case 'Escape': this.close(); break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // An open tab is switched to; a bookmark or a visited page opens in a new tab.
  #openAt(i, { background = false } = {}) {
    const item = this.#items[i];
    if (!item) return;
    this.close({ restore: false });
    if (item.kind === 'tab') this.#actions.activate(item.id);
    else this.#actions.open(item.url, { background });
  }

  dispose() {
    for (const off of this.#unsubs) off();
    this.#search.cancel();
    this.#el?.remove();
  }
}

// The title with the matched letters in <mark>.
function marked(text, indices = []) {
  if (!indices.length) return text;
  const out = [];
  const set = new Set(indices);
  let run = '', inMark = false;
  const flush = () => { if (run) out.push(inMark ? h('mark', { text: run }) : run); run = ''; };
  // Indices count UTF-16 units, as the matcher's indexOf does.
  for (let i = 0; i < text.length; i++) {
    if (set.has(i) !== inMark) { flush(); inMark = !inMark; }
    run += text[i];
  }
  flush();
  return out;
}
