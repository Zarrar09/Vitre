// The bookmarks shelf (issue #117): one folder of the browser's own bookmarks as a row of site
// icons at the foot of the sidebar, on the same clear tiles as the notch. A folder is a tile
// with its first few icons in it, and fans out into a small grid above the row, which stays
// inside the sidebar and so never covers the page. ShelfModel reads what is shown and no more.
//
// Arranging is done by dragging: along the row or the grid to move, onto a folder to put it in,
// onto another bookmark to make a folder of the two, into the tab list to open it there, and
// out of the sidebar to take it away, with a way to undo that.

import { h, icon, flip, letterIcon, swallowClick } from './dom.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { UndoPill } from './undo-pill.mjs';
import { ShelfModel, dropSpot } from '../core/bookmark-shelf.mjs';

const DRAG_START = 5;        // pixels before a press becomes a drag
const REMOVE_AT = 28;        // pixels outside the sidebar where letting go removes
const NEAR = 12;             // pixels around the shelf that still count as on it
const COLUMNS = 4;           // of the open folder's grid (sidebar.css)
const EAGER = { row: 6, grid: 16 };   // icons drawn at once; the rest when they come near
const FLIGHT_MS = 560;
const FLIGHT_WAIT_MS = 1500; // how long a saved page's icon waits for its place to appear

const nameOf = node => node.title || node.url || (node.type === 'folder' ? 'Untitled folder' : 'Untitled');

export class BookmarkShelf {
  #host; #settings; #motion; #hooks;
  #model = null; #offModel = null; #idle = 0;
  #unsubs = [];
  #row; #grid;               // the two places with marks: { el, marks: id -> mark, stop, eager }
  #shown = null;             // the folder the grid shows
  #top = null;               // the folder of the row it was opened from
  #closing = null;           // the animation of the stack going away
  #near = null;              // watches for marks that come into view
  #spotted = [];             // elements marked as a drop target
  #landing = null;           // what should arrive from somewhere: { id, parentId, rect, arc }
  #quiet = null;             // an address just dropped here, which needs no flight
  #dragging = false;
  #undo = null;

  // host: a BookmarkHost (src/core/host.mjs). hooks, given by the sidebar:
  //   tabTarget(x, y): where a bookmark dropped at x, y would open among the tabs, or null
  //   showIndicator(target | null): shows that place, or hides the indicator
  //   open(id, target): opens the bookmark at that place
  //   dragging(on): true while a bookmark is being dragged
  //   homeTab(): the id of the tab in front when it is Vitre's home, to open a bookmark in
  //   savedFrom(url): the element a page's icon flies from when it is saved, or null
  //   menu(items, x, y, options), menuOpen(): the sidebar's context menu
  constructor({ host, settings, motion, hooks = {} }) {
    this.#host = host;
    this.#settings = settings;
    this.#motion = motion;
    this.#hooks = hooks;

    this.rowEl = h('div', { class: 'vt-shelf-row', role: 'toolbar', 'aria-label': 'Bookmarks' });
    this.hintEl = h('p', { class: 'vt-shelf-hint', text: 'Press the star to keep a page here, or drag a tab.', hidden: true });
    this.el = h('section', { class: 'vt-shelf', 'aria-label': 'Bookmarks shelf' }, this.rowEl, this.hintEl);

    this.backBtn = h('button', { class: 'vt-stack-back', type: 'button', title: 'Back', 'aria-label': 'Back', onclick: () => this.#goBack() }, icon('back'));
    this.titleEl = h('input', { class: 'vt-stack-title', type: 'text', 'aria-label': 'Folder name', spellcheck: 'false', autocomplete: 'off', maxlength: '200' });
    this.gridEl = h('div', { class: 'vt-stack-grid' });
    this.emptyEl = h('p', { class: 'vt-stack-empty', text: 'Nothing in here yet.', hidden: true });
    this.stackEl = h('div', { class: 'vt-stack vt-glass', role: 'group', hidden: true },
      h('div', { class: 'vt-stack-head' }, this.backBtn, this.titleEl), this.gridEl, this.emptyEl);
    this.lineEl = h('div', { class: 'vt-shelf-line', hidden: true });

    this.#row = { el: this.rowEl, marks: new Map(), stop: null, order: '', eager: EAGER.row, names: false };
    this.#grid = { el: this.gridEl, marks: new Map(), stop: null, order: '', eager: EAGER.grid, names: true };
    for (const place of [this.#row, this.#grid]) {
      place.el.addEventListener('click', e => this.#onClick(e, place));
      place.el.addEventListener('auxclick', e => { if (e.button === 1) this.#onClick(e, place, { background: true }); });
      place.el.addEventListener('contextmenu', e => this.#onContextMenu(e, place));
      place.el.addEventListener('keydown', e => this.#onKeyDown(e, place));
      place.el.addEventListener('pointerdown', e => this.#onPointerDown(e, place));
      place.el.addEventListener('focusin', e => {
        const mark = this.#markFrom(e.target, place);
        if (mark) { place.stop = mark.node.id; this.#syncStops(place); }
      });
    }
    this.rowEl.addEventListener('wheel', e => this.#onWheel(e), { passive: false });
    this.rowEl.addEventListener('scroll', () => this.#edges(), { passive: true });
    this.titleEl.addEventListener('keydown', e => this.#onTitleKey(e));
    this.titleEl.addEventListener('blur', () => this.#rename());
    this.onOutside = e => { if (!this.#holds(e.target)) this.close(); };
    this.onEscape = e => this.#onEscape(e);

    for (const key of ['sidebar.bookmarks', 'sidebar.bookmarksFolder']) this.#unsubs.push(settings.on(key, () => this.#sync()));
    this.#unsubs.push(host.on('change', change => this.#onAdded(change)));
    this.#sync();
  }

  get model() { return this.#model; }
  get isOpen() { return !!this.#shown; }
  get #win() { return this.el.ownerDocument.defaultView; }
  get #focused() { return this.el.ownerDocument.activeElement; }
  get #sidebar() { return this.el.parentElement; }

  // The model is made once the window has nothing better to do, so a start waits for nothing.
  #sync() {
    const on = !!this.#settings.get('sidebar.bookmarks');
    this.el.hidden = !on;
    if (!on) { this.#drop(); return; }
    if (this.#model) { this.close(); this.#model.setRoot(this.#settings.get('sidebar.bookmarksFolder')); return; }
    if (this.#idle) return;
    const start = () => {
      this.#idle = 0;
      this.#model = new ShelfModel(this.#host, { root: this.#settings.get('sidebar.bookmarksFolder') });
      this.#offModel = this.#model.on('change', () => this.#render());
      this.#render();
    };
    if (this.#win?.requestIdleCallback) this.#idle = this.#win.requestIdleCallback(start, { timeout: 2000 });
    else start();
  }

  #drop() {
    if (this.#idle) this.#win?.cancelIdleCallback?.(this.#idle);
    this.#idle = 0;
    this.#offModel?.();
    this.#model?.dispose();
    this.#model = this.#offModel = null;
    this.#render();
  }

  // ---- Marks: one icon, or one folder, in the row or the grid.

  #render() {
    const model = this.#model;
    const items = (model?.items ?? []).filter(n => n.type !== 'separator');
    this.#fill(this.#row, items);
    this.hintEl.hidden = !model?.loaded || items.length > 0;
    this.rowEl.hidden = !items.length;
    this.#edges();
    this.#renderStack();
    this.#land();
  }

  // Updates a place by id, so focus, scroll and running animations survive a change. What was
  // there slides to its new place; what is new pops in.
  #fill(place, nodes) {
    const { el, marks } = place;
    const order = nodes.map(n => n.id).join(' ');
    const changed = order !== place.order;
    const slide = changed && marks.size ? flip(el, this.#motion) : null;
    const focused = [...el.children].findIndex(c => c.contains(this.#focused));
    const ids = new Set(nodes.map(n => n.id));
    for (const [id, mark] of marks) {
      if (ids.has(id)) continue;
      this.#near?.unobserve(mark.el);
      mark.el.remove();
      marks.delete(id);
    }
    const fresh = [];
    let at = el.firstElementChild;
    nodes.forEach((node, i) => {
      let mark = marks.get(node.id);
      if (!mark) {
        mark = this.#makeMark(node, place);
        marks.set(node.id, mark);
        fresh.push(mark);
      }
      mark.node = node;
      mark.near ||= i < place.eager;
      this.#patch(mark, place);
      if (mark.el === at) at = at.nextElementSibling;
      else el.insertBefore(mark.el, at);
    });
    place.order = order;
    if (slide) {
      slide();
      for (const mark of fresh) {
        if (mark.node.id === this.#landing?.id) continue;   // it arrives in a way of its own
        this.#motion.animate(mark.el, [{ opacity: 0, scale: '0.5' }, { opacity: 1, scale: '1' }], { spring: 'pop' });
      }
    }
    if (changed) this.#syncStops(place);
    // A focused mark that went away hands focus to the one now in its place.
    if (focused !== -1 && !el.contains(this.#focused)) {
      const left = this.#list(place);
      left[Math.min(focused, left.length - 1)]?.el.focus();
    }
  }

  #makeMark(node, place) {
    const el = node.type === 'separator'
      ? h('span', { class: 'vt-mark-sep', role: 'separator', 'data-id': node.id })
      : h('button', { class: 'vt-mark', type: 'button', tabindex: '-1', 'data-id': node.id, 'data-type': node.type },
        h('span', { class: 'vt-tile' }), place.names ? h('span', { class: 'vt-mark-name' }) : null);
    return { el, node, icons: [], drawn: null, near: false };
  }

  #patch(mark, place) {
    const { el, node } = mark;
    if (node.type === 'separator') return;
    const name = nameOf(node);
    setAttr(el, 'title', node.url ? `${name}\n${node.url}` : name);
    setAttr(el, 'aria-label', name);
    if (place.names && el.lastElementChild.textContent !== name) el.lastElementChild.textContent = name;
    const folder = node.type === 'folder';
    if (folder) setAttr(el, 'aria-expanded', String(node.id === this.#top && !!this.#model.open));
    mark.icons = (folder ? this.#model.pile(node.id) : [node]).map(n => n.icon || letterIcon({ title: n.title, url: n.url }));
    if (mark.near) this.#draw(mark);
    else this.#watch(mark);
  }

  #draw(mark) {
    const key = mark.icons.join('\n');
    if (mark.drawn === key) return;
    mark.drawn = key;
    const tile = mark.el.firstElementChild;
    tile.classList.toggle('vt-pile', mark.node.type === 'folder' && mark.icons.length > 0);
    if (!mark.icons.length) { tile.replaceChildren(icon('folder')); return; }
    const old = tile.querySelectorAll('img');
    const imgs = mark.icons.map((src, i) => old[i] ?? h('img', { alt: '', draggable: 'false' }));
    tile.replaceChildren(...imgs);
    imgs.forEach((img, i) => showSiteIcon(img, mark.icons[i]));
  }

  // In a long row or a large folder, an icon is drawn once its mark is about to be seen.
  #watch(mark) {
    const Observer = this.#win?.IntersectionObserver;
    if (!Observer) { mark.near = true; this.#draw(mark); return; }
    this.#near ??= new Observer(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        this.#near.unobserve(target);
        const seen = this.#row.marks.get(target.dataset.id) ?? this.#grid.marks.get(target.dataset.id);
        if (seen?.el === target) { seen.near = true; this.#draw(seen); }
      }
    }, { rootMargin: '80px' });
    this.#near.observe(mark.el);
  }

  #markFrom(target, place) { return place.marks.get(target?.closest?.('.vt-mark')?.dataset.id) ?? null; }
  #list(place) { return [...place.el.children].map(el => place.marks.get(el.dataset.id)).filter(m => m && m.node.type !== 'separator'); }

  // Roving tabindex, as in the tab list: one mark of each place is reachable with Tab.
  #syncStops(place) {
    const list = this.#list(place);
    if (!list.some(m => m.node.id === place.stop)) place.stop = list[0]?.node.id ?? null;
    for (const m of list) m.el.tabIndex = m.node.id === place.stop ? 0 : -1;
  }

  // The row fades at an end with more behind it, and the wheel moves it sideways.
  #edges() {
    const { scrollLeft, scrollWidth, clientWidth } = this.rowEl;
    const before = scrollLeft > 2, after = scrollLeft < scrollWidth - clientWidth - 2;
    setAttr(this.rowEl, 'data-more', before && after ? 'both' : before ? 'before' : after ? 'after' : 'none');
  }

  #onWheel(e) {
    const row = this.rowEl;
    if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 34 : e.deltaMode === 2 ? e.deltaY * row.clientWidth : e.deltaY;
    row.scrollBy({ left: px, behavior: this.#motion.effective === 'full' ? 'smooth' : 'instant' });
  }

  // ---- The stack: the open folder, fanned out above the row.

  #renderStack() {
    const model = this.#model;
    const id = model?.open ?? null;
    if (!id) { if (this.#shown) this.#hideStack(); return; }
    if (!model.openLoaded) return;
    const before = this.#shown;
    const items = model.openItems;
    if (before !== id) this.#clear(this.#grid);
    this.#fill(this.#grid, items);
    this.emptyEl.hidden = items.length > 0;
    this.gridEl.hidden = !items.length;
    const folder = model.find(id);
    if (before !== id || this.#focused !== this.titleEl) this.titleEl.value = nameOf(folder);
    this.titleEl.readOnly = !!folder.root;
    this.backBtn.hidden = model.depth < 2;
    if (before === id) return;
    this.#shown = id;
    if (!before) this.#showStack();
    this.#list(this.#grid).slice(0, EAGER.grid).forEach((mark, i) => this.#motion.animate(mark.el,
      [{ opacity: 0, scale: '0.5', translate: '0 14px' }, { opacity: 1, scale: '1', translate: '0 0' }], { spring: 'pop', delay: 16 + i * 14, fill: 'backwards' }));
  }

  #showStack() {
    this.#closing?.cancel();
    this.#closing = null;
    const stack = this.stackEl;
    stack.hidden = false;
    const side = this.#sidebar.getBoundingClientRect(), shelf = this.el.getBoundingClientRect();
    const pile = (this.#row.marks.get(this.#top)?.el ?? this.el).getBoundingClientRect();
    stack.style.bottom = `${Math.round(side.bottom - shelf.top + 4)}px`;
    stack.style.setProperty('--vt-stack-x', `${Math.round(pile.left + pile.width / 2 - side.left - stack.offsetLeft)}px`);
    this.#motion.animate(stack, [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
    this.#listen('addEventListener');
  }

  #hideStack() {
    const stack = this.stackEl;
    this.#listen('removeEventListener');
    if (this.#focused === this.titleEl) this.#rename();   // a name still being typed is kept
    const top = this.#row.marks.get(this.#top)?.el;
    if (stack.contains(this.#focused)) top?.focus();
    this.#shown = this.#top = null;
    if (top) setAttr(top, 'aria-expanded', 'false');
    const gone = () => { this.#closing = null; stack.hidden = true; this.#clear(this.#grid); };
    this.#closing = this.#motion.play(stack, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.8)' }], { spring: 'snappy', speed: 1.6 });
    if (this.#closing) this.#closing.finished.then(gone, () => {});
    else gone();
  }

  #listen(method) {
    const doc = this.el.ownerDocument;
    doc[method]('pointerdown', this.onOutside, true);
    doc[method]('focusin', this.onOutside, true);
    doc[method]('keydown', this.onEscape, true);
  }

  #clear(place) {
    for (const mark of place.marks.values()) this.#near?.unobserve(mark.el);
    place.marks.clear();
    place.el.replaceChildren();
    place.order = '';
    place.stop = null;
  }

  async #enter(node, { focus = false } = {}) {
    if (this.#row.marks.has(node.id)) this.#top = node.id;
    await this.#model.enter(node.id);
    if (focus && this.#shown === node.id) (this.#list(this.#grid)[0]?.el ?? this.titleEl).focus();
  }

  #goBack() {
    const model = this.#model;
    if (!model || model.depth < 2) { this.close(); return; }
    const from = model.open, held = this.stackEl.contains(this.#focused);
    model.back();
    if (held) this.#grid.marks.get(from)?.el.focus();
  }

  close() { this.#model?.close(); }

  // Presses on these leave the stack open: the stack, the row under it, and what belongs to them.
  #holds(target) {
    return !target?.closest || this.stackEl.contains(target) || this.el.contains(target) || !!target.closest('.vt-menu, .vt-undo');
  }

  #onEscape(e) {
    if (e.key !== 'Escape' || this.#dragging || e.target === this.titleEl || this.#hooks.menuOpen?.()) return;
    e.preventDefault();
    e.stopPropagation();
    this.#goBack();
  }

  #onTitleKey(e) {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') this.titleEl.value = nameOf(this.#model.find(this.#shown) ?? {});
    this.titleEl.blur();
    this.#list(this.#grid)[0]?.el.focus();
  }

  #rename() {
    const node = this.#shown && this.#model?.find(this.#shown);
    if (!node || node.root) return;
    const title = this.titleEl.value.trim();
    if (!title) this.titleEl.value = nameOf(node);
    else if (title !== nameOf(node)) this.#host.rename(node.id, title).catch(() => {});
  }

  // ---- Opening, the menu and the keyboard.

  // A bookmark opens in a new tab, or in place of Vitre's home when that is what is showing.
  #activate(node, { background = false, focus = false } = {}) {
    if (node.type === 'folder') {
      if (node.id === this.#top && this.#model.open) this.close();
      else this.#enter(node, { focus });
      return;
    }
    const tab = background ? null : this.#hooks.homeTab?.() ?? null;
    this.#host.open(node.id, { background, tab }).catch(() => null);
    if (!background) this.close();
  }

  #onClick(e, place, { background = e.ctrlKey || e.metaKey || e.shiftKey } = {}) {
    const mark = this.#markFrom(e.target, place);
    if (!mark) return;
    e.preventDefault();
    if (background && mark.node.type === 'folder') this.#openAll(mark.node);
    else this.#activate(mark.node, { background, focus: e.detail === 0 });
  }

  async #openAll(folder) {
    const inside = (await this.#host.children(folder.id)).filter(n => n.type === 'bookmark');
    for (const n of inside) await this.#host.open(n.id, { background: true }).catch(() => null);
  }

  #onContextMenu(e, place) {
    const mark = this.#markFrom(e.target, place);
    if (!mark) return;
    e.preventDefault();
    const { node, el } = mark;
    const r = el.getBoundingClientRect();
    const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [r.left + 8, r.bottom];
    const items = node.type === 'folder' ? [
      { label: 'Open folder', run: () => this.#enter(node, { focus: true }) },
      { label: 'Open all in tabs', disabled: !this.#model.pile(node.id).length, run: () => this.#openAll(node) },
    ] : [
      { label: 'Open in a new tab', run: () => this.#host.open(node.id).catch(() => null) },
      { label: 'Open in the background', run: () => this.#activate(node, { background: true }) },
    ];
    if (!node.root) {
      items.push('separator');
      if (node.type === 'folder') items.push({ label: 'Rename', run: () => this.#startRename(node) });
      if (place === this.#grid) items.push({ label: 'Move to the shelf', run: () => this.#model.move(node.id, null) });
      items.push({ label: node.type === 'folder' ? 'Remove folder' : 'Remove', run: () => this.#remove(node) });
    }
    this.#hooks.menu?.(items, x, y, { returnFocus: el, label: `Actions for ${nameOf(node)}` });
  }

  async #startRename(node) {
    if (this.#shown !== node.id) await this.#enter(node);
    if (this.#shown !== node.id) return;
    this.titleEl.focus();
    this.titleEl.select();
  }

  async #remove(node) {
    const undo = await this.#host.remove(node.id).catch(() => null);
    if (!undo) return;
    this.#undo ??= new UndoPill({ root: this.el.closest('.vitre'), motion: this.#motion });
    this.#undo.show(`Removed ${nameOf(node)}`, undo);
  }

  #onKeyDown(e, place) {
    const mark = this.#markFrom(e.target, place);
    if (!mark || e.altKey || e.metaKey) return;
    const { node } = mark;
    const inGrid = place === this.#grid;
    const list = this.#list(place), i = list.indexOf(mark);
    const step = { ArrowLeft: -1, ArrowRight: 1, ...(inGrid ? { ArrowUp: -COLUMNS, ArrowDown: COLUMNS } : {}) }[e.key];
    if (e.ctrlKey) {
      // Ctrl with Left or Right carries the bookmark along.
      if (Math.abs(step) !== 1) return;
      const past = list[step < 0 ? i - 1 : i + 1];
      if (past && !node.root && !past.node.root) this.#model.move(node.id, (step < 0 ? past : list[i + 2])?.node.id ?? null, inGrid ? this.#shown : undefined);
    } else if (step) list[i + step]?.el.focus();
    else if (e.key === 'Home') list[0].el.focus();
    else if (e.key === 'End') list.at(-1).el.focus();
    else if (e.key === 'ArrowUp' && node.type === 'folder') this.#enter(node, { focus: true });
    else if (e.key === 'Backspace' && inGrid) this.#goBack();
    else if (e.key === 'Delete' && !node.root) this.#remove(node);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // ---- Dragging.

  // Where x, y falls in a place: { mark, on: true } on top of a mark, or { before, after } for the
  // gap between two, either of them null at an end. accepts(node): whether something may be
  // dropped onto that node.
  #spotIn(place, x, y, accepts, skip = null) {
    const list = this.#list(place).filter(m => m.node.id !== skip);
    const boxes = list.map(m => m.el.getBoundingClientRect());
    const level = place === this.#row && boxes.length ? (boxes[0].top + boxes[0].bottom) / 2 : y;
    const { at, on } = dropSpot(boxes, x, level);
    if (on && accepts(list[at].node)) return { place, on: true, mark: list[at] };
    const next = on && x > (boxes[at].left + boxes[at].right) / 2 ? at + 1 : at;
    return { place, on: false, before: list[next] ?? null, after: list[next - 1] ?? null };
  }

  #inside(el, x, y, by = 0) {
    if (el.hidden) return false;
    const r = el.getBoundingClientRect();
    return x >= r.left - by && x <= r.right + by && y >= r.top - by && y <= r.bottom + by;
  }

  // The stack or the row at x, y, the stack first since it lies over the rest.
  #placeAt(x, y) {
    if (this.#shown && this.#inside(this.stackEl, x, y)) return this.#grid;
    return this.#inside(this.el, x, y, NEAR) ? this.#row : null;
  }

  // Lights up a folder, or stands a line in a gap whose two neighbours lean apart.
  #showSpot(spot) {
    for (const el of this.#spotted) el.classList.remove('vt-mark-into', 'vt-mark-left', 'vt-mark-right', 'vt-shelf-into');
    this.#spotted = [];
    this.lineEl.hidden = true;
    if (!spot) return;
    const mark = (el, cls) => { el.classList.add(cls); this.#spotted.push(el); };
    if (spot.on) { mark(spot.mark.el, 'vt-mark-into'); return; }
    const beside = spot.before ?? spot.after;
    if (!beside) { mark(spot.place === this.#row ? this.el : this.stackEl, 'vt-shelf-into'); return; }
    const box = beside.el.getBoundingClientRect(), tile = beside.el.firstElementChild.getBoundingClientRect();
    const side = this.#sidebar.getBoundingClientRect();
    if (spot.before) mark(spot.before.el, 'vt-mark-right');
    if (spot.after) mark(spot.after.el, 'vt-mark-left');
    this.lineEl.hidden = false;
    this.lineEl.style.transform = `translate(${Math.round((spot.before ? box.left - 3 : box.right + 3) - side.left)}px, ${Math.round(tile.top - side.top)}px)`;
    this.lineEl.style.height = `${Math.round(tile.height)}px`;
  }

  #onPointerDown(e, place) {
    if (e.button !== 0) return;
    const mark = this.#markFrom(e.target, place);
    if (!mark || mark.node.root) return;
    const { node, el } = mark, win = this.#win;
    const layer = this.el.closest('.vitre') ?? this.#sidebar;
    const startX = e.clientX, startY = e.clientY;
    let ghost = null, spot = null, x = startX, y = startY, frame = 0;

    const look = () => {
      const at = this.#placeAt(x, y);
      const tab = !at && node.type === 'bookmark' ? this.#hooks.tabTarget?.(x, y) : null;
      if (at) {
        // In the row a bookmark dropped on another makes a folder; in a folder it only moves.
        const accepts = n => n.type === 'folder' || (at === this.#row && node.type === 'bookmark');
        spot = { kind: 'shelf', ...this.#spotIn(at, x, y, accepts, node.id) };
      } else if (tab) spot = { kind: 'tab', target: tab };
      else spot = this.#inside(this.#sidebar, x, y, REMOVE_AT) ? null : { kind: 'remove' };
      this.#showSpot(spot?.kind === 'shelf' ? spot : null);
      this.#hooks.showIndicator?.(tab);
      ghost.toggleAttribute('data-remove', spot?.kind === 'remove');
    };
    // Scrolls the row while the pointer rests near one of its ends.
    const scroll = () => {
      frame = 0;
      if (!ghost || this.#placeAt(x, y) !== this.#row) return;
      const r = this.rowEl.getBoundingClientRect(), was = this.rowEl.scrollLeft;
      const push = x < r.left + 18 ? -5 : x > r.right - 18 ? 5 : 0;
      if (!push) return;
      this.rowEl.scrollLeft += push;
      if (this.rowEl.scrollLeft === was) return;
      look();
      frame = win.requestAnimationFrame(scroll);
    };
    const move = ev => {
      x = ev.clientX; y = ev.clientY;
      if (!ghost) {
        if (Math.hypot(x - startX, y - startY) < DRAG_START) return;
        const tile = el.firstElementChild;
        ghost = h('div', { class: 'vt-mark-ghost', 'aria-hidden': 'true', style: { '--vt-mark-size': `${tile.getBoundingClientRect().width}px` } },
          tile.cloneNode(true), h('span', { class: 'vt-mark-ghost-note', text: 'Remove' }));
        layer.append(ghost);
        el.classList.add('vt-mark-lifted');
        this.#dragging = true;
        this.#hooks.dragging?.(true);
        try { el.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
      }
      const box = layer.getBoundingClientRect();
      ghost.style.transform = `translate(${x - box.left}px, ${y - box.top}px)`;
      look();
      if (!frame) frame = win.requestAnimationFrame(scroll);
    };
    const finish = (ev, drop) => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', cancel);
      win.removeEventListener('keydown', key, true);
      el.removeEventListener('lostpointercapture', cancel);
      win.cancelAnimationFrame(frame);
      if (!ghost) return;
      ev?.preventDefault();
      const held = ghost, from = held.firstElementChild.getBoundingClientRect();
      ghost = null;
      this.#dragging = false;
      el.classList.remove('vt-mark-lifted');
      this.#showSpot(null);
      this.#hooks.showIndicator?.(null);
      this.#hooks.dragging?.(false);
      if (drop && spot?.kind === 'remove') {
        this.#motion.animate(held, [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.4' }], { spring: 'snappy' }).then(() => held.remove());
      } else held.remove();
      if (drop && spot) this.#put(node, spot, from);
      else this.#glide(el, from);
      swallowClick(this.#sidebar, { held: !ev });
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
    el.addEventListener('lostpointercapture', cancel);
  }

  // Puts what was dragged where it was let go. from: where it was in the hand.
  async #put(node, spot, from) {
    if (spot.kind === 'remove') return this.#remove(node);
    if (spot.kind === 'tab') return this.#hooks.open?.(node.id, spot.target);
    this.#expect({ id: node.id, rect: from });
    if (!spot.on) return this.#model.move(node.id, spot.before?.node.id ?? null, spot.place === this.#grid ? this.#shown : undefined);
    if (spot.mark.node.type === 'folder') return this.#model.moveInto(node.id, spot.mark.node.id);
    // One bookmark on another: a folder of the two, open and ready to be named.
    const made = await this.#model.group(node.id, spot.mark.node.id);
    await this.#model.ready();
    const mark = this.#row.marks.get(made);
    return mark && this.#startRename(mark.node);
  }

  // ---- Arrivals.

  // Something will show up in a place soon, and comes from a rect when it does.
  #expect(landing) {
    this.#landing = landing;
    setTimeout(() => { if (this.#landing === landing) this.#landing = null; }, FLIGHT_WAIT_MS);
  }

  #onAdded({ added = [] } = {}) {
    for (const { id, parentId, url } of added) {
      if (url === this.#quiet) { this.#quiet = null; continue; }
      const from = this.el.hidden ? null : this.#hooks.savedFrom?.(url);
      if (from) this.#expect({ id, parentId, rect: from.getBoundingClientRect(), arc: true });
    }
  }

  #land() {
    const { id, parentId, rect, arc } = this.#landing ?? {};
    const mark = id && (this.#row.marks.get(id) ?? this.#grid.marks.get(id) ?? (arc && this.#row.marks.get(parentId)));
    if (!mark) return;
    this.#landing = null;
    mark.el.scrollIntoView?.({ block: 'nearest', inline: arc ? 'center' : 'nearest' });
    if (arc) this.#fly(mark, rect); else this.#glide(mark.el, rect);
  }

  #glide(el, from) {
    const to = el.firstElementChild.getBoundingClientRect();
    this.#motion.animate(el, [{ translate: `${from.left - to.left}px ${from.top - to.top}px` }, { translate: '0 0' }], { spring: 'snappy' });
  }

  // A saved page's icon goes from the star to its place in an arc: a small hop, then a fall. The
  // two directions are timed apart, each on an element of its own, which is what bends the path.
  #fly(mark, from) {
    const pop = () => this.#motion.animate(mark.el, [{ scale: '1.22' }, { scale: '1' }], { spring: 'bouncy' });
    const tile = mark.el.firstElementChild;
    if (this.#motion.effective !== 'full' || !tile.animate) { pop(); return; }
    const side = this.#sidebar.getBoundingClientRect(), to = tile.getBoundingClientRect();
    const dx = from.left + from.width / 2 - to.left - to.width / 2, dy = from.top + from.height / 2 - to.top - to.height / 2;
    const flier = tile.cloneNode(true);
    const own = mark.node.type !== 'folder';
    if (own) {
      const img = h('img', { alt: '' });   // its place in the row may not have been drawn yet
      flier.replaceChildren(img);
      showSiteIcon(img, mark.icons[0]);
    }
    const path = h('span', { class: 'vt-mark-flight', 'aria-hidden': 'true',
      style: { left: `${to.left - side.left}px`, top: `${to.top - side.top}px`, width: `${to.width}px`, height: `${to.height}px` } }, flier);
    this.#sidebar.append(path);
    if (own) mark.el.style.visibility = 'hidden';
    const duration = FLIGHT_MS / this.#motion.speed;
    path.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration, easing: 'cubic-bezier(0.3, 0, 0.5, 1)' });
    flier.animate([
      { translate: `0 ${dy}px`, scale: '0.4', easing: 'cubic-bezier(0.2, 0.7, 0.5, 1)' },
      { translate: `0 ${dy - 18}px`, scale: '0.7', offset: 0.25, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)' },
      { translate: '0 0', scale: '1' },
    ], { duration }).finished.catch(() => {}).then(() => {
      path.remove();
      mark.el.style.visibility = '';
      pop();
    });
  }

  // ---- For the sidebar, while a tab is dragged.

  // Where a tab at x, y would be bookmarked, or null when it is not over the shelf.
  target(x, y) {
    const place = this.#model ? this.#placeAt(x, y) : null;
    if (!place) return null;
    const spot = this.#spotIn(place, x, y, n => n.type === 'folder');
    if (spot.on) return { bookmark: true, parentId: spot.mark.node.id, spot };
    const parentId = place === this.#grid ? this.#shown : this.#model.rootId;
    return { bookmark: true, parentId, index: this.#model.indexBefore(spot.before?.node.id ?? null, null, parentId), spot };
  }

  showTarget({ spot }) { this.#showSpot(spot); }
  clearTarget() { this.#showSpot(null); }

  bookmarkTab(tab, { parentId, index }) {
    if (!tab?.url) return Promise.resolve(null);
    this.#quiet = tab.url;
    return this.#host.insert({ parentId, url: tab.url, title: tab.title || tab.url, index }).catch(() => null);
  }

  // Opens a bookmark as a tab at an absolute tab index.
  open(id, { pinned = false, index } = {}) { return this.#host.open(id, { pinned, index }).catch(() => null); }

  dispose() {
    for (const off of this.#unsubs) off();
    this.#unsubs = [];
    this.#drop();
    this.#closing?.cancel();
    this.#near?.disconnect();
    this.#undo?.dispose();
    for (const el of [this.stackEl, this.lineEl, this.el]) el.remove();
  }
}

function setAttr(el, name, value) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
