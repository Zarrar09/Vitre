// The bookmarks section of the sidebar (issue #47): one folder of the browser's own
// bookmarks, shown as a tree below the tabs. Folders open and close, and a bookmark opens
// in a new tab. Drag a tab onto the section to bookmark it, or drag a bookmark into the
// tab list to open it at that place. While the section is hidden or folded nothing is
// fetched and nothing is kept: BookmarkTree only exists while the tree is on screen.

import { h, icon, letterIcon } from './dom.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { BookmarkTree } from '../core/bookmarks.mjs';

const LABELS = { toolbar: 'Bookmarks', menu: 'Bookmarks menu', other: 'Other bookmarks' };
const DRAG_START = 5;

export class BookmarkSection {
  #host; #settings; #hooks;
  #tree = null; #offTree = null;
  #rows = new Map();   // id -> row element
  #info = new Map();   // id -> { node, level } for the rows on screen
  #stop = null;        // id of the row reachable with Tab
  #mark = null;        // element marked as the drop target
  #unsubs = [];

  // host: a BookmarkHost (src/core/host.mjs). hooks, given by the sidebar:
  //   tabTarget(x, y): where a bookmark dropped at x, y would open among the tabs, or null
  //   showIndicator(target | null): shows that place, or hides the indicator
  //   open(id, target): opens the bookmark at that place
  //   dragging(on): true while a bookmark is being dragged
  constructor({ host, settings, hooks = {} }) {
    this.#host = host;
    this.#settings = settings;
    this.#hooks = hooks;

    this.labelEl = h('span', { class: 'vt-bm-label' });
    this.toggleEl = h('button', { class: 'vt-bm-toggle', onclick: () => this.fold(!this.folded) }, icon('chevron'), this.labelEl);
    this.treeEl = h('div', { class: 'vt-bm-tree', role: 'tree' });
    this.emptyEl = h('p', { class: 'vt-bm-empty', text: 'Drag a tab here to bookmark it.', hidden: true });
    this.bodyEl = h('div', { class: 'vt-bm-body' }, this.treeEl, this.emptyEl);
    this.el = h('section', { class: 'vt-bm' }, this.toggleEl, this.bodyEl);
    this.toggleEl.setAttribute('aria-controls', this.bodyEl.id = `vt-bm-body-${++sections}`);

    this.treeEl.addEventListener('click', e => this.#onClick(e));
    this.treeEl.addEventListener('auxclick', e => this.#onAuxClick(e));
    this.treeEl.addEventListener('keydown', e => this.#onKeyDown(e));
    this.treeEl.addEventListener('pointerdown', e => this.#onPointerDown(e));
    this.treeEl.addEventListener('focusin', e => { const row = this.#rowFrom(e.target); if (row) this.#setStop(row.dataset.id); });

    for (const key of ['sidebar.bookmarks', 'sidebar.bookmarksFolder', 'sidebar.bookmarksFolded']) {
      this.#unsubs.push(settings.on(key, () => this.#sync()));
    }
    this.#sync();
  }

  get folded() { return !!this.#settings.get('sidebar.bookmarksFolded'); }
  get tree() { return this.#tree; }

  fold(folded) { this.#settings.set('sidebar.bookmarksFolded', !!folded); }

  // Creates the tree when the section is on screen and open, and lets it go otherwise.
  #sync() {
    const shown = !!this.#settings.get('sidebar.bookmarks');
    const open = shown && !this.folded;
    const folder = this.#settings.get('sidebar.bookmarksFolder');
    this.el.hidden = !shown;
    this.labelEl.textContent = LABELS[folder] ?? LABELS.toolbar;
    this.treeEl.setAttribute('aria-label', this.labelEl.textContent);
    this.toggleEl.setAttribute('aria-expanded', String(open));
    this.bodyEl.hidden = !open;
    if (open && !this.#tree) {
      this.#tree = new BookmarkTree(this.#host, { root: folder });
      this.#offTree = this.#tree.on('change', () => this.#render());
    } else if (!open && this.#tree) {
      this.#dropTree();
    } else if (open) {
      this.#tree.setRoot(folder);
    }
    this.#render();
  }

  #dropTree() {
    this.#offTree?.();
    this.#tree?.dispose();
    this.#tree = null;
    this.#offTree = null;
  }

  // Updates the rows in place, by id, so focus and scroll position survive a change.
  #render() {
    const rows = this.#tree?.rows() ?? [];
    const doc = this.el.ownerDocument;
    const focusedIndex = [...this.treeEl.children].findIndex(el => el.contains(doc.activeElement));
    this.#info.clear();
    let cursor = this.treeEl.firstElementChild;
    for (const r of rows) {
      const { node } = r;
      this.#info.set(node.id, { node, level: r.level });
      let el = this.#rows.get(node.id);
      if (el && el.dataset.type !== node.type) { el.remove(); el = null; }
      if (!el) { el = this.#createRow(node); this.#rows.set(node.id, el); }
      this.#patchRow(el, r);
      if (el === cursor) cursor = cursor.nextElementSibling;
      else this.treeEl.insertBefore(el, cursor);
    }
    for (const [id, el] of this.#rows) {
      if (this.#info.has(id)) continue;
      el.remove();
      this.#rows.delete(id);
    }
    const root = this.#tree ? this.#tree.children(this.#tree.rootId) : null;
    this.emptyEl.hidden = !(root && root.length === 0);
    // A focused row that went away hands focus to the row now in its place.
    if (focusedIndex !== -1 && !this.treeEl.contains(doc.activeElement)) {
      const items = this.#items();
      const next = items[Math.min(focusedIndex, items.length - 1)];
      if (next) this.#focus(next.dataset.id);
    }
    this.#syncStops();
  }

  #createRow(node) {
    if (node.type === 'separator') {
      return h('div', { class: 'vt-bm-sep', role: 'separator', 'data-id': node.id, 'data-type': node.type });
    }
    const folder = node.type === 'folder';
    return h('div', { class: 'vt-bm-row', role: 'treeitem', 'data-id': node.id, 'data-type': node.type, tabindex: '-1' },
      h('span', { class: 'vt-bm-twisty', 'aria-hidden': 'true' }, folder ? icon('chevron') : null),
      folder ? h('span', { class: 'vt-bm-icon', 'aria-hidden': 'true' }, icon('folder')) : h('img', { class: 'vt-bm-icon', alt: '', draggable: 'false' }),
      h('span', { class: 'vt-bm-title' }));
  }

  #patchRow(el, { node, level, size, pos, expanded, loading }) {
    el.style.setProperty('--vt-bm-level', String(level));
    if (node.type === 'separator') return;
    const text = node.title || node.url || (node.type === 'folder' ? 'Untitled folder' : 'Untitled');
    const title = el.querySelector('.vt-bm-title');
    if (title.textContent !== text) title.textContent = text;
    setAttr(el, 'title', node.url ? `${text}\n${node.url}` : text);
    setAttr(el, 'aria-level', String(level));
    setAttr(el, 'aria-setsize', String(size));
    setAttr(el, 'aria-posinset', String(pos));
    if (node.type === 'folder') {
      setAttr(el, 'aria-expanded', String(expanded));
      setAttr(el, 'aria-busy', String(loading));
    } else {
      const img = el.querySelector('img');
      const src = node.icon || letterIcon({ title: node.title, url: node.url });
      showSiteIcon(img, src);
    }
  }

  #items() { return [...this.treeEl.children].filter(el => el.dataset.type !== 'separator'); }

  #rowFrom(target) {
    const row = target?.closest?.('.vt-bm-row');
    return row && this.treeEl.contains(row) ? row : null;
  }

  // Roving tabindex, as in the tab list: one row is reachable with Tab.
  #setStop(id) {
    this.#stop = id;
    this.#syncStops();
  }

  #syncStops() {
    const items = this.#items();
    if (!items.some(el => el.dataset.id === this.#stop)) this.#stop = items[0]?.dataset.id ?? null;
    for (const el of items) el.tabIndex = el.dataset.id === this.#stop ? 0 : -1;
  }

  #focus(id) {
    const row = this.#rows.get(id);
    if (!row) return;
    this.#setStop(id);
    row.focus();
    row.scrollIntoView?.({ block: 'nearest' });
  }

  // Opens a bookmark in a new tab, or opens and closes a folder.
  activate(id, { background = false } = {}) {
    const info = this.#info.get(id);
    if (!info) return;
    if (info.node.type === 'folder') this.#tree.toggle(id);
    else if (info.node.type === 'bookmark') this.#host.open(id, { background }).catch(() => null);
  }

  #onClick(e) {
    const row = this.#rowFrom(e.target);
    if (row) this.activate(row.dataset.id, { background: e.ctrlKey || e.metaKey });
  }

  #onAuxClick(e) {
    if (e.button !== 1) return;
    const row = this.#rowFrom(e.target);
    if (!row || row.dataset.type !== 'bookmark') return;
    e.preventDefault();
    this.activate(row.dataset.id, { background: true });
  }

  // The tree keys from the ARIA tree pattern.
  #onKeyDown(e) {
    const row = this.#rowFrom(e.target);
    if (!row || e.target !== row || e.altKey || e.ctrlKey || e.metaKey) return;
    const items = this.#items();
    const i = items.indexOf(row);
    const { node, level } = this.#info.get(row.dataset.id) ?? {};
    if (!node) return;
    const folder = node.type === 'folder';
    const open = folder && this.#tree.isExpanded(node.id);
    const go = el => el && this.#focus(el.dataset.id);
    let handled = true;
    switch (e.key) {
      case 'ArrowDown': go(items[i + 1]); break;
      case 'ArrowUp': go(items[i - 1]); break;
      case 'Home': go(items[0]); break;
      case 'End': go(items.at(-1)); break;
      case 'ArrowRight':
        if (folder && !open) this.#tree.expand(node.id);
        else if (open && this.#info.get(items[i + 1]?.dataset.id)?.level > level) go(items[i + 1]);
        break;
      case 'ArrowLeft':
        if (open) this.#tree.collapse(node.id);
        else go(items.slice(0, i).reverse().find(el => this.#info.get(el.dataset.id)?.level === level - 1));
        break;
      case 'Enter': case ' ':
        this.activate(node.id, { background: e.shiftKey });
        break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // Drag a bookmark into the tab list to open it there. A small copy of the row follows
  // the pointer; the tab list shows where the new tab will go. Escape cancels.
  #onPointerDown(e) {
    if (e.button !== 0) return;
    const row = this.#rowFrom(e.target);
    if (!row || row.dataset.type !== 'bookmark') return;
    const doc = this.el.ownerDocument;
    const win = doc.defaultView;
    const layer = this.el.parentElement ?? this.el;
    const startX = e.clientX, startY = e.clientY;
    let ghost = null, target = null;

    const move = ev => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_START) return;
        ghost = h('div', { class: 'vt-bm-ghost vt-glass', 'aria-hidden': 'true' },
          row.querySelector('img')?.cloneNode() ?? null,
          h('span', { class: 'vt-bm-title', text: row.querySelector('.vt-bm-title').textContent }));
        layer.append(ghost);
        row.classList.add('vt-dragging');
        this.#hooks.dragging?.(true);
        try { row.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
      }
      const box = layer.getBoundingClientRect();
      ghost.style.transform = `translate(${ev.clientX - box.left + 10}px, ${ev.clientY - box.top - 15}px)`;
      target = this.#hooks.tabTarget?.(ev.clientX, ev.clientY) ?? null;
      this.#hooks.showIndicator?.(target);
    };
    const finish = (ev, drop) => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', cancel);
      win.removeEventListener('keydown', key, true);
      row.removeEventListener('lostpointercapture', cancel);
      if (!ghost) return;
      ev?.preventDefault();
      ghost.remove();
      ghost = null;
      row.classList.remove('vt-dragging');
      this.#hooks.showIndicator?.(null);
      this.#hooks.dragging?.(false);
      if (drop && target) this.#hooks.open?.(row.dataset.id, target);
      // Swallow the click that follows a drag.
      const swallow = stop => stop.stopPropagation();
      this.treeEl.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => this.treeEl.removeEventListener('click', swallow, { capture: true }), 0);
    };
    const up = ev => finish(ev, true);
    const cancel = ev => finish(ev, false);
    const key = ev => {
      if (ev.key !== 'Escape' || !ghost) return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(null, false);
    };
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    win.addEventListener('pointercancel', cancel);
    win.addEventListener('keydown', key, true);
    row.addEventListener('lostpointercapture', cancel);
  }

  // Where a tab dragged to x, y would be bookmarked, or null when it is not over the section.
  // Over the middle of a folder: into that folder. Over a bookmark or the edge of a folder:
  // before or after it. Anywhere else on the section, the heading included: at the end of
  // the folder the section shows.
  target(x, y) {
    if (this.el.hidden) return null;
    const box = this.el.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
    const rootId = this.#host.roots[this.#settings.get('sidebar.bookmarksFolder')] ?? this.#host.roots.toolbar;
    if (this.#tree) {
      const body = this.bodyEl.getBoundingClientRect();
      for (const el of y >= body.top && y <= body.bottom ? this.treeEl.children : []) {
        const r = el.getBoundingClientRect();
        if (y < r.top || y > r.bottom) continue;
        const { node } = this.#info.get(el.dataset.id) ?? {};
        if (!node) break;
        const folder = node.type === 'folder';
        if (folder && y > r.top + r.height / 4 && y < r.bottom - r.height / 4) return { bookmark: true, parentId: node.id, into: el };
        const after = y > r.top + r.height / 2;
        if (after && folder && this.#tree.isExpanded(node.id)) return { bookmark: true, parentId: node.id, index: 0, after: el };
        return { bookmark: true, parentId: node.parentId, index: node.index + (after ? 1 : 0), before: after ? null : el, after: after ? el : null };
      }
    }
    return { bookmark: true, parentId: rootId, into: this.el };
  }

  // Shows a target from target(): a folder or the section lights up, otherwise the
  // sidebar's drop line goes between rows. hostRect: the box the indicator is placed in.
  showTarget(t, indicator, hostRect) {
    this.clearTarget();
    if (t.into) {
      indicator.hidden = true;
      this.#mark = t.into;
      this.#mark.classList.add('vt-bm-drop');
      return;
    }
    const ref = t.before ?? t.after;
    const r = ref.getBoundingClientRect();
    const y = (t.before ? r.top - 1 : r.bottom + 1) - hostRect.top;
    indicator.hidden = false;
    indicator.classList.remove('vt-vertical');
    Object.assign(indicator.style, { left: `${r.left - hostRect.left}px`, top: `${y - 1}px`, width: `${r.width}px`, height: '' });
  }

  clearTarget() {
    this.#mark?.classList.remove('vt-bm-drop');
    this.#mark = null;
  }

  // Bookmarks a tab at a target from target(). A folder it lands in opens, so it can be seen.
  bookmarkTab(tab, t) {
    if (!tab?.url) return Promise.resolve(null);
    const opened = t.into && t.into !== this.el && this.#tree?.expand(t.parentId);
    return Promise.resolve(opened)
      .then(() => this.#host.insert({ parentId: t.parentId, url: tab.url, title: tab.title || tab.url, index: t.index }))
      .catch(() => null);
  }

  // Opens a bookmark as a tab at an absolute tab index.
  open(id, { pinned = false, index } = {}) {
    return this.#host.open(id, { pinned, index }).catch(() => null);
  }

  dispose() {
    for (const off of this.#unsubs) off();
    this.#unsubs = [];
    this.clearTarget();
    this.#dropTree();
    this.el.remove();
  }
}

let sections = 0;

function setAttr(el, name, value) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
