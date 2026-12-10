// The vertical tab sidebar. Pinned tabs sit in an icon grid, the rest in rows.
// The DOM is updated by tab id: rows are created, patched, moved or removed,
// never rebuilt as a whole.

import { h, icon, flip } from './dom.mjs';

export class Sidebar {
  #model; #tabs; #settings; #motion;
  #rows = new Map();
  #unsubs = [];
  #actions;

  constructor({ model, settings, motion, actions = {} }) {
    this.#model = model;
    this.#tabs = model.host;
    this.#settings = settings;
    this.#motion = motion;
    this.#actions = actions;

    this.pinnedEl = h('div', { class: 'vt-sb-pinned', role: 'tablist', 'aria-label': 'Pinned tabs', 'aria-orientation': 'horizontal' });
    this.listEl = h('div', { class: 'vt-sb-list', role: 'tablist', 'aria-label': 'Tabs', 'aria-orientation': 'vertical' });
    this.el = h('nav', { class: 'vt-sidebar vt-glass', 'aria-label': 'Vitre tabs' },
      h('div', { class: 'vt-sb-header' },
        h('span', { class: 'vt-sb-brand', text: 'Vitre' }),
        h('button', { class: 'vt-icon-button vt-sb-new', title: 'New tab', 'aria-label': 'New tab', onclick: () => this.#newTab() }, icon('plus'))),
      this.pinnedEl,
      h('div', { class: 'vt-sb-scroll' }, this.listEl),
      h('div', { class: 'vt-sb-footer' },
        h('button', { class: 'vt-icon-button', title: 'Tab launcher', 'aria-label': 'Open tab launcher', onclick: e => this.#actions.openLauncher?.(e) }, icon('orbit')),
        h('button', { class: 'vt-icon-button', title: 'Vitre settings', 'aria-label': 'Open Vitre settings', onclick: () => this.#actions.openSettings?.() }, icon('gear'))));

    this.el.addEventListener('click', e => this.#onClick(e));
    this.el.addEventListener('auxclick', e => this.#onAuxClick(e));
    this.el.addEventListener('keydown', e => this.#onKeyDown(e));

    this.#applyWidth();
    this.#unsubs.push(settings.on('sidebar.width', () => this.#applyWidth()));
    this.#unsubs.push(model.on('change', diff => this.#update(diff)));
    this.#renderAll();
  }

  #applyWidth() {
    this.el.style.setProperty('--vt-sidebar-width', `${this.#settings.get('sidebar.width')}px`);
  }

  #newTab() {
    this.#actions.newTab ? this.#actions.newTab() : this.#tabs.open({ url: 'about:newtab', title: 'New Tab' });
  }

  #renderAll() {
    for (const tab of this.#model.list()) this.#rows.set(tab.id, this.#createRow(tab));
    this.#placeRows();
  }

  #createRow(tab) {
    const el = h('div', { class: 'vt-tab', role: 'tab', 'data-id': tab.id, tabindex: '-1' },
      h('img', { class: 'vt-tab-icon', alt: '', draggable: 'false' }),
      h('span', { class: 'vt-tab-title' }),
      h('span', { class: 'vt-tab-state', 'aria-hidden': 'true' }),
      h('button', { class: 'vt-tab-close', tabindex: '-1', 'aria-label': 'Close tab', title: 'Close tab' }, icon('close')));
    this.#patchRow(el, tab);
    return el;
  }

  #patchRow(el, tab) {
    const img = el.querySelector('.vt-tab-icon');
    const src = tab.icon || '';
    if (img.getAttribute('src') !== src) {
      if (src) img.setAttribute('src', src); else img.removeAttribute('src');
    }
    el.querySelector('.vt-tab-title').textContent = tab.title || tab.url;
    el.title = `${tab.title}\n${tab.url}`;
    el.classList.toggle('vt-pinned', tab.pinned);
    el.classList.toggle('vt-active', tab.active);
    el.classList.toggle('vt-discarded', tab.discarded);
    el.setAttribute('aria-selected', String(tab.active));
    const state = el.querySelector('.vt-tab-state');
    const want = tab.audible ? 'speaker' : tab.discarded ? 'sleep' : '';
    if (state.dataset.icon !== want) {
      state.dataset.icon = want;
      state.replaceChildren(...(want ? [icon(want)] : []));
    }
    const label = [tab.title || tab.url, tab.pinned && 'pinned', tab.audible && 'playing audio', tab.discarded && 'unloaded'].filter(Boolean).join(', ');
    el.setAttribute('aria-label', label);
  }

  // Puts every row in the right container and order, touching only rows that are out of place.
  #placeRows() {
    const tabs = this.#model.list();
    const place = (container, list) => {
      let cursor = container.firstElementChild;
      for (const tab of list) {
        const row = this.#rows.get(tab.id);
        if (row === cursor) { cursor = cursor.nextElementSibling; continue; }
        container.insertBefore(row, cursor);
      }
    };
    place(this.pinnedEl, tabs.filter(t => t.pinned));
    place(this.listEl, tabs.filter(t => !t.pinned));
    this.pinnedEl.hidden = !tabs.some(t => t.pinned);
    this.#syncTabStops();
  }

  // Roving tabindex: exactly one row is reachable with Tab. That is the focused row
  // while focus is inside the sidebar, otherwise the active tab.
  #syncTabStops() {
    const focused = this.#rowFrom(this.el.ownerDocument.activeElement ?? null);
    const stop = focused?.dataset.id ?? this.#model.active()?.id ?? this.#model.list()[0]?.id;
    for (const [id, row] of this.#rows) row.tabIndex = id === stop ? 0 : -1;
  }

  #focusRow(id) {
    const row = this.#rows.get(id);
    if (!row) return;
    for (const r of this.#rows.values()) r.tabIndex = -1;
    row.tabIndex = 0;
    row.focus();
    row.scrollIntoView?.({ block: 'nearest' });
  }

  #onKeyDown(e) {
    const row = this.#rowFrom(e.target);
    if (!row || e.target !== row) return;
    const ids = this.#model.list().map(t => t.id);
    const i = ids.indexOf(row.dataset.id);
    const tab = this.#model.get(row.dataset.id);
    const step = d => ids[Math.min(ids.length - 1, Math.max(0, i + d))];
    let handled = true;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      this.moveBy(row.dataset.id, e.key === 'ArrowUp' ? -1 : 1);
      requestAnimationFrame(() => this.#focusRow(row.dataset.id));
    } else switch (e.key) {
      case 'ArrowDown': case 'ArrowRight': this.#focusRow(step(1)); break;
      case 'ArrowUp': case 'ArrowLeft': this.#focusRow(step(-1)); break;
      case 'Home': this.#focusRow(ids[0]); break;
      case 'End': this.#focusRow(ids.at(-1)); break;
      case 'Enter': case ' ': this.#tabs.activate(row.dataset.id); break;
      case 'Delete': case 'Backspace': {
        const next = ids[i + 1] ?? ids[i - 1];
        this.#tabs.close(row.dataset.id);
        if (next) this.#focusRow(next);
        break;
      }
      case 'p': case 'P':
        if (e.ctrlKey || e.metaKey || e.altKey) { handled = false; break; }
        this.#tabs.pin(row.dataset.id, !tab.pinned);
        requestAnimationFrame(() => this.#focusRow(row.dataset.id));
        break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // Moves a tab by a number of places inside its own section (pinned or not).
  moveBy(id, delta) {
    const tab = this.#model.get(id);
    if (!tab) return;
    const section = this.#model.list().filter(t => t.pinned === tab.pinned);
    const j = section.findIndex(t => t.id === id) + delta;
    if (j < 0 || j >= section.length) return;
    this.#tabs.move(id, this.#model.indexOf(section[j].id));
  }

  #update({ added, removed, changed, moved }) {
    const doFlip = flip(this.listEl, this.#motion);
    const doFlipPinned = flip(this.pinnedEl, this.#motion);
    for (const id of removed) {
      const row = this.#rows.get(id);
      this.#rows.delete(id);
      row?.remove();
    }
    for (const id of changed) {
      const row = this.#rows.get(id), tab = this.#model.get(id);
      if (row && tab) this.#patchRow(row, tab);
    }
    for (const id of added) {
      const tab = this.#model.get(id);
      if (tab) this.#rows.set(id, this.#createRow(tab));
    }
    if (added.length || removed.length || moved || changed.length) this.#placeRows();
    doFlip();
    doFlipPinned();
    for (const id of added) {
      const row = this.#rows.get(id);
      if (row) this.#motion.animate(row, [{ opacity: 0, transform: 'translateX(-12px) scale(0.96)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
    }
  }

  #rowFrom(target) {
    const row = target.closest?.('.vt-tab');
    return row && this.el.contains(row) ? row : null;
  }

  #onClick(e) {
    const row = this.#rowFrom(e.target);
    if (!row) return;
    if (e.target.closest('.vt-tab-close')) this.#tabs.close(row.dataset.id);
    else this.#tabs.activate(row.dataset.id);
  }

  #onAuxClick(e) {
    if (e.button !== 1) return;
    const row = this.#rowFrom(e.target);
    if (row) { e.preventDefault(); this.#tabs.close(row.dataset.id); }
  }

  rowFor(id) { return this.#rows.get(id) ?? null; }

  dispose() {
    for (const u of this.#unsubs) u();
    this.el.remove();
  }
}
