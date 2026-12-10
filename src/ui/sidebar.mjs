// The vertical tab sidebar. Pinned tabs sit in an icon grid, the rest in rows.
// The DOM is updated by tab id: rows are created, patched, moved or removed,
// never rebuilt as a whole.

import { h, icon, flip } from './dom.mjs';
import { Menu } from './menu.mjs';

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
    this.el.addEventListener('pointerdown', e => this.#onPointerDown(e));
    this.el.addEventListener('contextmenu', e => this.#onContextMenu(e));
    this.indicator = h('div', { class: 'vt-drop-indicator', hidden: true });
    this.el.append(this.indicator);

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

  // Drag to reorder. Rows stay in place while dragging; a line shows where the tab will land.
  // Dropping over the pinned grid pins the tab, dropping over the list unpins it.
  #onPointerDown(e) {
    if (e.button !== 0) return;
    const row = this.#rowFrom(e.target);
    if (!row || e.target.closest('.vt-tab-close')) return;
    const startX = e.clientX, startY = e.clientY;
    let drag = null;
    const move = ev => {
      if (!drag) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        drag = { id: row.dataset.id };
        row.classList.add('vt-dragging');
        this.el.classList.add('vt-drag-active');
      }
      row.style.transform = `translate(${ev.clientX - startX}px, ${ev.clientY - startY}px)`;
      drag.target = this.#dropTarget(ev.clientX, ev.clientY, row);
      this.#showIndicator(drag.target);
    };
    const end = ev => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', end);
      win.removeEventListener('pointercancel', end);
      if (!drag) return;
      ev.preventDefault();
      row.classList.remove('vt-dragging');
      this.el.classList.remove('vt-drag-active');
      this.indicator.hidden = true;
      const settle = flip(row.parentElement, this.#motion, ':scope > .vt-dragging, :scope > [data-id]');
      row.style.transform = '';
      if (ev.type === 'pointerup' && drag.target) this.#drop(drag.id, drag.target);
      settle();
      // Swallow the click that follows a drag.
      const swallow = stop => stop.stopPropagation();
      this.el.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => this.el.removeEventListener('click', swallow, { capture: true }), 0);
    };
    const win = this.el.ownerDocument.defaultView;
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', end);
    win.addEventListener('pointercancel', end);
  }

  #dropTarget(x, y, dragged) {
    const pr = this.pinnedEl.getBoundingClientRect();
    const lr = this.listEl.getBoundingClientRect();
    const overPinned = !this.pinnedEl.hidden ? (y <= pr.bottom + 4) : (y < lr.top - 4);
    const container = overPinned ? this.pinnedEl : this.listEl;
    const rows = [...container.children].filter(r => r !== dragged && r.dataset.id);
    let index = rows.length, before = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      const hit = overPinned
        ? (y < r.top || (y <= r.bottom && x < r.left + r.width / 2))
        : y < r.top + r.height / 2;
      if (hit) { index = i; before = rows[i]; break; }
    }
    return { pinned: overPinned, index, before, after: before ? null : rows.at(-1) ?? null, container };
  }

  #showIndicator(t) {
    const host = this.el.getBoundingClientRect();
    const ref = t.before ?? t.after;
    const ind = this.indicator;
    ind.hidden = false;
    ind.classList.toggle('vt-vertical', t.pinned);
    if (!ref) {
      const r = t.container.getBoundingClientRect();
      Object.assign(ind.style, { left: `${r.left - host.left}px`, top: `${r.top - host.top}px`, width: t.pinned ? '' : `${r.width}px`, height: '' });
      return;
    }
    const r = ref.getBoundingClientRect();
    if (t.pinned) {
      const x = (t.before ? r.left - 3 : r.right + 3) - host.left;
      Object.assign(ind.style, { left: `${x - 1}px`, top: `${r.top - host.top}px`, height: `${r.height}px`, width: '' });
    } else {
      const y = (t.before ? r.top - 1 : r.bottom + 1) - host.top;
      Object.assign(ind.style, { left: `${r.left - host.left}px`, top: `${y - 1}px`, width: `${r.width}px`, height: '' });
    }
  }

  #drop(id, { pinned, index }) {
    const tab = this.#model.get(id);
    if (!tab) return;
    if (tab.pinned !== pinned) this.#tabs.pin(id, pinned);
    const pinnedCount = this.#model.pinned().filter(t => t.id !== id).length;
    this.#tabs.move(id, pinned ? index : pinnedCount + index);
  }

  #onContextMenu(e) {
    const row = this.#rowFrom(e.target);
    if (!row) return;
    e.preventDefault();
    this.menu ??= new Menu(this.el.parentElement);
    const tab = this.#model.get(row.dataset.id);
    const others = this.#model.list().filter(t => t.id !== tab.id && !t.discarded && !t.active);
    this.menu.open([
      { label: tab.pinned ? 'Unpin tab' : 'Pin tab', run: () => this.#tabs.pin(tab.id, !tab.pinned) },
      { label: 'Unload tab', disabled: tab.discarded, run: () => this.unload(tab.id) },
      { label: 'Unload other tabs', disabled: !others.length, run: () => this.unloadOthers(tab.id) },
      'separator',
      { label: 'Close tab', run: () => this.#tabs.close(tab.id) },
    ], e.clientX, e.clientY);
  }

  // Unloads a tab. The active tab cannot be unloaded, so switch to the previous one first.
  unload(id) {
    const tab = this.#model.get(id);
    if (!tab || tab.discarded) return;
    if (tab.active) {
      const prev = this.#model.mru().find(t => t.id !== id);
      if (!prev) return;
      this.#tabs.activate(prev.id);
    }
    this.#tabs.discard(id);
  }

  unloadOthers(keepId) {
    for (const t of this.#model.list()) {
      if (t.id !== keepId && !t.active && !t.discarded && !t.audible && !t.sharing) this.#tabs.discard(t.id);
    }
  }

  rowFor(id) { return this.#rows.get(id) ?? null; }

  dispose() {
    for (const u of this.#unsubs) u();
    this.menu?.dispose();
    this.el.remove();
  }
}
