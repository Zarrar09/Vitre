// Bookmarks (issue #117): a floating glass panel to pick one from and be gone. A shortcut, the
// bookmark button in the sidebar and the notch open it, and it grows out of where it was asked
// for. It shows one folder of the browser's own bookmarks: site icons with their names on clear
// tiles, and folders as tiles with their first few icons in them, which open in place. Typing
// finds a bookmark in any folder. What it shows is read when it opens and let go when it closes.
//
// Arranging is done by dragging: between two others to move, onto a folder to put it in, onto
// another bookmark to make a folder of the two, onto the back button to take it out, and into
// the sidebar's tab list to open it there.

import { h, icon, flip, letterIcon, swallowClick } from './dom.mjs';
import { UndoPill } from './undo-pill.mjs';
import { BookmarkFolders, dropSpot } from '../core/bookmark-folders.mjs';

const DRAG_START = 5;       // pixels before a press becomes a drag
const EAGER = 24;           // icons drawn at once; the rest when they come near
const FOUND_MAX = 30;       // bookmarks a search shows
const READ_WAIT_MS = 150;   // how long opening waits for the folders' icons
const SPRING_MS = 450;      // a tab held over the button this long opens the panel
const LANDING_MS = 1500;    // how long something dropped may take to show up in its place

const nameOf = node => node.title || node.url || (node.type === 'folder' ? 'Untitled folder' : 'Untitled');

export class BookmarkPanel {
  #host; #settings; #motion; #hooks;
  #model = null;             // BookmarkFolders while the panel is open
  #offModel = null;
  #shown = null;             // the folder in the grid
  #marks = new Map();        // id -> { el, node, icons, drawn, near }
  #order = '';
  #found = null;             // the bookmarks a search found, or null while a folder is shown
  #asked = 0;                // the search last asked for, so a slow one cannot replace a newer
  #returnTo = null;          // what had focus before
  #stop = null;              // the mark Tab goes to
  #closing = null;           // the animation of the panel going away
  #near = null;              // watches for marks that come into view
  #spotted = [];             // elements showing where a drop would go
  #spring = 0;
  #landing = null;           // { id, rect }: what was just dropped, and where from
  #dragging = false;
  #undo = null;

  // host: a BookmarkHost (src/core/host.mjs). button: the one in the sidebar that opens the
  // panel. hooks, given by the sidebar:
  //   tabTarget(x, y): where a bookmark dropped at x, y would open among the tabs, or null
  //   showIndicator(target | null): shows that place, or hides the indicator
  //   open(id, target): opens the bookmark at that place
  //   dragging(on): true while a bookmark is being dragged
  //   homeTab(): the id of the tab in front when it is Vitre's home, to open a bookmark in
  //   menu(items, x, y, options), menuOpen(): the sidebar's context menu
  constructor({ host, button, settings, motion, hooks = {} }) {
    this.#host = host;
    this.#settings = settings;
    this.#motion = motion;
    this.#hooks = hooks;

    this.button = button;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    this.backBtn = h('button', { class: 'vt-marks-back', type: 'button', title: 'Back', 'aria-label': 'Back', onclick: () => this.#goBack() }, icon('back'));
    this.titleEl = h('input', { class: 'vt-marks-title', type: 'text', 'aria-label': 'Folder name', spellcheck: 'false', autocomplete: 'off', maxlength: '200' });
    this.gridEl = h('div', { class: 'vt-marks-grid' });
    this.emptyEl = h('p', { class: 'vt-marks-empty', hidden: true });
    this.lineEl = h('div', { class: 'vt-marks-line', hidden: true });
    this.searchEl = h('input', { class: 'vt-marks-search', type: 'text', placeholder: 'Find a bookmark', 'aria-label': 'Find a bookmark', spellcheck: 'false', autocomplete: 'off' });
    this.headEl = h('div', { class: 'vt-marks-head', hidden: true }, this.backBtn, this.titleEl);
    this.el = h('div', { class: 'vt-marks vt-glass', role: 'dialog', 'aria-label': 'Bookmarks', tabindex: '-1', hidden: true },
      h('div', { class: 'vt-marks-bar' }, icon('search'), this.searchEl), this.headEl, this.gridEl, this.emptyEl, this.lineEl);

    const grid = this.gridEl;
    grid.addEventListener('click', e => this.#onClick(e));
    grid.addEventListener('auxclick', e => { if (e.button === 1) this.#onClick(e, { background: true }); });
    grid.addEventListener('contextmenu', e => this.#onContextMenu(e));
    grid.addEventListener('keydown', e => this.#onKeyDown(e));
    grid.addEventListener('pointerdown', e => this.#onPointerDown(e));
    grid.addEventListener('focusin', e => {
      const mark = this.#markFrom(e.target);
      if (mark) { this.#stop = mark.node.id; this.#syncStops(); }
    });
    this.searchEl.addEventListener('input', () => this.#find());
    this.searchEl.addEventListener('keydown', e => this.#onSearchKey(e));
    this.titleEl.addEventListener('keydown', e => this.#onTitleKey(e));
    this.titleEl.addEventListener('blur', () => this.#rename());
    this.onOutside = e => { if (!this.#holds(e.target)) this.close(); };
    this.onEscape = e => this.#onEscape(e);
  }

  get isOpen() { return !!this.#model; }
  get #win() { return this.el.ownerDocument.defaultView; }
  get #focused() { return this.el.ownerDocument.activeElement; }
  get #layer() { return this.button.closest('.vitre'); }

  // ---- Opening and closing.

  toggle(options) { if (this.isOpen) this.close(); else this.open(options); }

  // from: the element it was asked for from, which it grows out of. focus: false while a tab is
  // being dragged onto it.
  async open({ from = null, focus = true } = {}) {
    if (this.#model) return;
    this.#closing?.cancel();
    this.#finishClose();
    const model = this.#model = new BookmarkFolders(this.#host, { root: this.#settings.get('sidebar.bookmarksFolder') });
    this.button.setAttribute('aria-expanded', 'true');
    this.#returnTo = this.#focused;
    this.#listen('addEventListener');
    // Waits for the folders' icons too, so the panel comes up complete.
    await Promise.race([model.ready(), new Promise(done => setTimeout(done, READ_WAIT_MS))]);
    if (this.#model !== model) return;
    this.#offModel = model.on('change', () => this.#render());
    if (!this.el.parentElement) this.#layer.append(this.el);
    this.searchEl.value = '';
    this.el.hidden = false;
    this.#render();
    this.#growFrom(from);
    this.#motion.animate(this.el, [{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
    if (focus) this.searchEl.focus();
  }

  // restore: gives focus back to where it was. Not after opening a bookmark, which moves it to
  // the page.
  close({ restore = true } = {}) {
    if (!this.#model) return;
    if (this.#focused === this.titleEl) this.#rename();   // a name still being typed is kept
    this.#listen('removeEventListener');
    if (this.el.contains(this.#focused)) {
      if (restore) this.#returnTo?.focus?.();
      if (this.el.contains(this.#focused)) this.#focused.blur();
    }
    this.#returnTo = null;
    this.#found = null;
    this.#asked++;
    this.clearTarget();
    this.button.setAttribute('aria-expanded', 'false');
    this.#offModel?.();
    this.#model.dispose();
    this.#model = this.#offModel = null;
    this.#closing = this.el.hidden ? null : this.#motion.play(this.el,
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.9)' }], { spring: 'snappy', speed: 1.8 });
    if (this.#closing) this.#closing.finished.then(() => this.#finishClose(), () => {});
    else this.#finishClose();
  }

  #finishClose() {
    this.#closing = null;
    this.el.hidden = true;
    this.#clear();
    this.#shown = null;
  }

  #growFrom(from) {
    const r = from?.getBoundingClientRect(), panel = this.el.getBoundingClientRect();
    this.el.style.transformOrigin = r ? `${Math.round(r.left + r.width / 2 - panel.left)}px ${Math.round(r.top + r.height / 2 - panel.top)}px` : '';
  }

  #listen(method) {
    const doc = this.el.ownerDocument;
    doc[method]('pointerdown', this.onOutside, true);
    doc[method]('focusin', this.onOutside, true);
    doc[method]('keydown', this.onEscape, true);
  }

  // Presses on these leave the panel open: the panel, its button, and what belongs to it.
  #holds(target) {
    return !target?.closest || this.el.contains(target) || this.button.contains(target) || !!target.closest('.vt-menu, .vt-undo');
  }

  async #enter(node, { focus = false } = {}) {
    const model = this.#model;
    await model?.enter(node.id);
    if (focus && this.#shown === node.id) (this.#list()[0]?.el ?? this.el).focus();
  }

  // Out of a search, then out of a folder, then away.
  #goBack() {
    const model = this.#model;
    if (this.#found) { this.searchEl.value = ''; this.#find(); this.searchEl.focus(); return; }
    if (!model?.open) { this.close(); return; }
    const from = model.open, held = this.el.contains(this.#focused);
    model.back();
    if (held) (this.#marks.get(from)?.el ?? this.searchEl).focus();
  }

  #onEscape(e) {
    if (e.key !== 'Escape' || this.#dragging || e.target === this.titleEl || this.#hooks.menuOpen?.()) return;
    e.preventDefault();
    e.stopPropagation();
    this.#goBack();
  }

  // ---- Marks: one site, or one folder.

  #render() {
    const model = this.#model;
    if (!model?.shownLoaded && !this.#found) return;
    const id = this.#found ? 'found' : model.folder, items = this.#found ?? model.shown;
    const entered = this.#shown !== id;
    if (entered) this.#clear();
    this.#shown = id;
    this.#fill(items);
    this.gridEl.hidden = !items.length;
    this.emptyEl.hidden = items.length > 0;
    this.emptyEl.textContent = this.#found ? 'No bookmark matches.' : model.open ? 'Nothing in here yet.' : 'Press the star on a page to keep it here, or drag a tab onto the bookmark button.';
    // The way back and the name, which the root needs neither of.
    const folder = this.#found || !model.open ? null : model.find(id);
    this.headEl.hidden = !folder;
    if (folder && (entered || this.#focused !== this.titleEl)) this.titleEl.value = nameOf(folder);
    this.titleEl.readOnly = !!folder?.root;
    this.titleEl.tabIndex = this.titleEl.readOnly ? -1 : 0;
    this.gridEl.toggleAttribute('data-found', !!this.#found);   // Enter opens the first
    if (entered && !this.#found) {
      this.#list().slice(0, EAGER).forEach((mark, i) => this.#motion.animate(mark.el,
        [{ opacity: 0, scale: '0.5', translate: '0 14px' }, { opacity: 1, scale: '1', translate: '0 0' }], { spring: 'pop', delay: 16 + i * 14, fill: 'backwards' }));
    }
    this.#land();
  }

  // Updates the grid by id, so focus, scroll and running animations survive a change. What was
  // there slides to its new place; what is new pops in.
  #fill(nodes) {
    const grid = this.gridEl, marks = this.#marks;
    const order = nodes.map(n => n.id).join(' ');
    const changed = order !== this.#order;
    const slide = changed && marks.size ? flip(grid, this.#motion) : null;
    const focused = [...grid.children].findIndex(c => c.contains(this.#focused));
    const ids = new Set(nodes.map(n => n.id));
    for (const [id, mark] of marks) {
      if (ids.has(id)) continue;
      this.#near?.unobserve(mark.el);
      mark.el.remove();
      marks.delete(id);
    }
    const fresh = [];
    let at = grid.firstElementChild;
    nodes.forEach((node, i) => {
      let mark = marks.get(node.id);
      if (!mark) {
        mark = makeMark(node);
        marks.set(node.id, mark);
        fresh.push(mark);
      }
      mark.node = node;
      mark.near ||= i < EAGER;
      this.#patch(mark);
      if (mark.el === at) at = at.nextElementSibling;
      else grid.insertBefore(mark.el, at);
    });
    this.#order = order;
    if (slide) {
      slide();
      for (const mark of fresh) {
        if (mark.node.id === this.#landing?.id) continue;   // it arrives in a way of its own
        this.#motion.animate(mark.el, [{ opacity: 0, scale: '0.5' }, { opacity: 1, scale: '1' }], { spring: 'pop' });
      }
    }
    if (changed) this.#syncStops();
    // A focused mark that went away hands focus to the one now in its place.
    if (focused !== -1 && !grid.contains(this.#focused)) {
      const left = this.#list();
      (left[Math.min(focused, left.length - 1)]?.el ?? this.el).focus();
    }
  }

  #patch(mark) {
    const { el, node } = mark;
    if (node.type === 'separator') return;
    const name = nameOf(node);
    setAttr(el, 'title', node.url ? `${name}\n${node.url}` : name);
    setAttr(el, 'aria-label', name);
    if (el.lastElementChild.textContent !== name) el.lastElementChild.textContent = name;
    const shows = node.type === 'folder' ? this.#model?.pile(node.id) : [node];
    mark.icons = shows?.map(n => n.icon || letterIcon(n.title ? { title: n.title } : n)) ?? null;
    if (mark.near) draw(mark);
    else this.#watch(mark);
  }

  // In a large folder, an icon is drawn once its mark is about to be seen.
  #watch(mark) {
    const Observer = this.#win?.IntersectionObserver;
    if (!Observer) { mark.near = true; draw(mark); return; }
    this.#near ??= new Observer(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        this.#near.unobserve(target);
        const seen = this.#marks.get(target.dataset.id);
        if (seen?.el === target) { seen.near = true; draw(seen); }
      }
    }, { rootMargin: '80px' });
    this.#near.observe(mark.el);
  }

  #clear() {
    this.#near?.disconnect();
    this.#marks.clear();
    this.gridEl.replaceChildren();
    this.#order = '';
    this.#stop = null;
  }

  #markFrom(target) { return this.#marks.get(target?.closest?.('.vt-mark')?.dataset.id) ?? null; }
  #list() { return [...this.gridEl.children].map(el => this.#marks.get(el.dataset.id)).filter(m => m && m.node.type !== 'separator'); }

  // Roving tabindex, as in the tab list: one mark is reachable with Tab.
  #syncStops() {
    const list = this.#list();
    if (!list.some(m => m.node.id === this.#stop)) this.#stop = list[0]?.node.id ?? null;
    for (const m of list) m.el.tabIndex = m.node.id === this.#stop ? 0 : -1;
  }

  // ---- Finding one.

  async #find() {
    const query = this.searchEl.value.trim(), asked = ++this.#asked;
    const found = query ? await this.#host.search(query, FOUND_MAX).catch(() => []) : null;
    if (asked !== this.#asked || !this.#model) return;
    this.#found = found;
    this.#render();
    this.gridEl.scrollTop = 0;
  }

  // Focus stays in the field while typing. Down goes into the grid, and Enter opens the first.
  #onSearchKey(e) {
    const first = this.#list()[0];
    if (e.key === 'ArrowDown') first?.el.focus();
    else if (e.key === 'Enter') { if (this.#found && first) this.#activate(first.node, { background: e.shiftKey }); else first?.el.focus(); }
    else if (e.key === 'Backspace' && !this.searchEl.value && this.#model.open) this.#goBack();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // ---- A folder's name.

  #onTitleKey(e) {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') this.titleEl.value = nameOf(this.#model.find(this.#shown) ?? {});
    (this.#list()[0]?.el ?? this.el).focus();
  }

  #rename() {
    const node = this.#model?.open && this.#model.find(this.#model.open);
    if (!node || node.root) return;
    const title = this.titleEl.value.trim();
    if (!title) this.titleEl.value = nameOf(node);
    else if (title !== nameOf(node)) this.#host.rename(node.id, title).catch(() => {});
  }

  async #startRename(node) {
    if (this.#shown !== node.id) await this.#enter(node);
    if (this.#shown !== node.id) return;
    this.titleEl.focus();
    this.titleEl.select();
  }

  // ---- Opening a bookmark, the menu and the keyboard.

  // A bookmark opens in a new tab, or in place of Vitre's home when that is what is showing.
  #activate(node, { background = false, focus = false } = {}) {
    if (node.type === 'folder') { this.#enter(node, { focus }); return; }
    const tab = background ? null : this.#hooks.homeTab?.() ?? null;
    this.#host.open(node.id, { background, tab }).catch(() => null);
    if (!background) this.close({ restore: false });
  }

  #onClick(e, { background = e.ctrlKey || e.metaKey || e.shiftKey } = {}) {
    const mark = this.#markFrom(e.target);
    if (!mark) return;
    e.preventDefault();
    if (e.target.closest('.vt-mark-x')) { this.#remove(mark.node); return; }
    if (background && mark.node.type === 'folder') this.#openAll(mark.node);
    else this.#activate(mark.node, { background, focus: e.detail === 0 });
  }

  async #openAll(folder) {
    const inside = (await this.#host.children(folder.id)).filter(n => n.type === 'bookmark');
    for (const n of inside) await this.#host.open(n.id, { background: true }).catch(() => null);
  }

  #onContextMenu(e) {
    const mark = this.#markFrom(e.target);
    if (!mark) return;
    e.preventDefault();
    const { node, el } = mark;
    const r = el.getBoundingClientRect();
    const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [r.left + 8, r.bottom];
    const items = node.type === 'folder' ? [
      { label: 'Open folder', run: () => this.#enter(node, { focus: true }) },
      { label: 'Open all in tabs', disabled: !this.#model.pile(node.id)?.length, run: () => this.#openAll(node) },
    ] : [
      { label: 'Open in a new tab', run: () => { this.#host.open(node.id).catch(() => null); this.close({ restore: false }); } },
      { label: 'Open in the background', run: () => this.#activate(node, { background: true }) },
    ];
    if (!node.root) {
      items.push('separator');
      if (node.type === 'folder') items.push({ label: 'Rename', run: () => this.#startRename(node) });
      if (this.#model.parent && !this.#found) items.push({ label: 'Move out of this folder', run: () => this.#model.moveInto(node.id, this.#model.parent) });
      items.push({ label: node.type === 'folder' ? 'Remove folder' : 'Remove', run: () => this.#remove(node) });
    }
    this.#hooks.menu?.(items, x, y, { returnFocus: el, label: `Actions for ${nameOf(node)}` });
  }

  async #remove(node) {
    if (await this.#takeAway(this.#host.remove(node.id), nameOf(node)) && this.#found) this.#find();
  }

  // The page of a tab is no longer bookmarked, wherever its bookmarks were (issue #147).
  removePage(tab) { return this.#takeAway(this.#host.removePage(tab.url), tab.title || tab.url); }

  // Offers back what was removed. removal: resolves to its undo, or null when there was nothing.
  async #takeAway(removal, name) {
    const undo = await removal.catch(() => null);
    if (!undo) return false;
    this.#undo ??= new UndoPill({ root: this.#layer, motion: this.#motion });
    this.#undo.show(`Removed ${name}`, undo);
    return true;
  }

  #onKeyDown(e) {
    const mark = this.#markFrom(e.target);
    if (!mark || e.altKey || e.metaKey) return;
    const { node } = mark;
    const list = this.#list(), i = list.indexOf(mark);
    const columns = this.#win.getComputedStyle(this.gridEl).gridTemplateColumns.split(' ').length;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key];
    if (e.ctrlKey) {
      // Ctrl with Left or Right carries the bookmark along.
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || this.#found) return;
      const past = list[i + step];
      if (past && !node.root && !past.node.root) this.#model.move(node.id, (step < 0 ? past : list[i + 2])?.node.id ?? null);
    } else if (e.key === 'ArrowUp' && i < columns) this.searchEl.focus();
    else if (step) (list[i + step] ?? (e.key === 'ArrowDown' ? list.at(-1) : null))?.el.focus();
    else if (e.key === 'Home') list[0].el.focus();
    else if (e.key === 'End') list.at(-1).el.focus();
    else if (e.key === 'Backspace') this.#goBack();
    else if (e.key === 'Delete' && !node.root) this.#remove(node);
    else if (e.key.length === 1 && e.key !== ' ') { this.searchEl.focus(); return; }   // and the letter goes in it
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // ---- Dragging.

  #inside(el, x, y, by = 0) {
    if (el.hidden) return false;
    const r = el.getBoundingClientRect();
    return x >= r.left - by && x <= r.right + by && y >= r.top - by && y <= r.bottom + by;
  }

  // Where x, y falls in the open panel, or null outside it. Either onto something, which is the
  // element into: a folder, or another bookmark to make a folder with (mate). Or into the gap
  // between two marks, before and after, either of them null at an end.
  #spotAt(x, y, dragged = null) {
    if (!this.#model || this.#found || !this.#inside(this.el, x, y)) return null;
    if (this.#model.parent && this.#inside(this.backBtn, x, y, 6)) return { into: this.backBtn, folder: this.#model.parent };
    const list = this.#list().filter(m => m.node.id !== dragged?.id);
    const boxes = list.map(m => m.el.getBoundingClientRect());
    const { at, on } = dropSpot(boxes, x, y);
    if (on) {
      const { el, node } = list[at];
      if (node.type === 'folder') return { into: el, folder: node.id };
      if (dragged?.type === 'bookmark') return { into: el, mate: node.id };
    }
    const next = on && x > (boxes[at].left + boxes[at].right) / 2 ? at + 1 : at;
    return { before: list[next] ?? null, after: list[next - 1] ?? null };
  }

  // Lights up what a drop goes into, or stands a line in a gap whose two neighbours lean apart.
  #showSpot(spot) {
    for (const el of this.#spotted) el.classList.remove('vt-mark-into', 'vt-mark-left', 'vt-mark-right');
    this.#spotted = [];
    this.lineEl.hidden = true;
    if (!spot) return;
    const mark = (el, cls) => { el.classList.add(cls); this.#spotted.push(el); };
    const beside = spot.before ?? spot.after;
    if (!beside) { mark(spot.into ?? this.el, 'vt-mark-into'); return; }
    const box = beside.el.getBoundingClientRect(), tile = beside.el.firstElementChild.getBoundingClientRect();
    const panel = this.el.getBoundingClientRect();
    if (spot.before) mark(spot.before.el, 'vt-mark-right');
    if (spot.after) mark(spot.after.el, 'vt-mark-left');
    this.lineEl.hidden = false;
    this.lineEl.style.transform = `translate(${Math.round((spot.before ? box.left - 2 : box.right + 2) - panel.left)}px, ${Math.round(tile.top - panel.top)}px)`;
    this.lineEl.style.height = `${Math.round(tile.height)}px`;
  }

  #onPointerDown(e) {
    if (e.button !== 0) return;
    const mark = this.#markFrom(e.target);
    if (!mark || mark.node.root || e.target.closest('.vt-mark-x')) return;
    const { node, el } = mark, win = this.#win;
    const layer = this.#layer;
    const startX = e.clientX, startY = e.clientY;
    let ghost = null, spot = null, x = startX, y = startY, frame = 0;

    const look = () => {
      const at = this.#spotAt(x, y, node);
      const tab = !at && node.type === 'bookmark' ? this.#hooks.tabTarget?.(x, y) : null;
      spot = at ?? (tab ? { tab } : null);
      this.#hooks.showIndicator?.(tab);   // first: hiding it clears the panel's own marks too
      this.#showSpot(at);
      ghost.toggleAttribute('data-into', !!spot?.into);
    };
    // Scrolls a long folder while the pointer rests near its top or bottom.
    const scroll = () => {
      frame = 0;
      if (!ghost || !this.#inside(this.el, x, y)) return;
      const r = this.gridEl.getBoundingClientRect(), was = this.gridEl.scrollTop;
      const push = y < r.top + 18 ? -5 : y > r.bottom - 18 ? 5 : 0;
      if (!push) return;
      this.gridEl.scrollTop += push;
      if (this.gridEl.scrollTop === was) return;
      look();
      frame = win.requestAnimationFrame(scroll);
    };
    const move = ev => {
      x = ev.clientX; y = ev.clientY;
      if (!ghost) {
        if (Math.hypot(x - startX, y - startY) < DRAG_START) return;
        const tile = el.firstElementChild;
        ghost = h('div', { class: 'vt-mark-ghost', 'aria-hidden': 'true', style: { '--vt-mark-size': `${tile.getBoundingClientRect().width}px` } },
          tile.cloneNode(true));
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
      const from = ghost.firstElementChild.getBoundingClientRect();
      ghost.remove();
      ghost = null;
      this.#dragging = false;
      el.classList.remove('vt-mark-lifted');
      this.#hooks.showIndicator?.(null);
      this.#showSpot(null);
      this.#hooks.dragging?.(false);
      if (drop && spot) this.#put(node, spot, from);
      else this.#glide(el, from);
      swallowClick(layer, { held: !ev });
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
    const model = this.#model;
    if (spot.tab) { this.close({ restore: false }); return this.#hooks.open?.(node.id, spot.tab); }
    if (!model) return;
    if (spot.folder) return model.moveInto(node.id, spot.folder);
    if (!spot.mate) { this.#expect({ id: node.id, rect: from }); return model.move(node.id, spot.before?.node.id ?? null); }
    // One bookmark on another: a folder of the two, open and ready to be named.
    const made = await model.group(node.id, spot.mate);
    await model.ready();
    const mark = this.#marks.get(made);
    if (mark) this.#startRename(mark.node);
  }

  // What was dropped shows up in its new place soon, and slides there from where it was let go.
  #expect(landing) {
    this.#landing = landing;
    setTimeout(() => { if (this.#landing === landing) this.#landing = null; }, LANDING_MS);
  }

  #land() {
    const { id, rect } = this.#landing ?? {};
    const mark = id && this.#marks.get(id);
    if (!mark) return;
    this.#landing = null;
    mark.el.scrollIntoView?.({ block: 'nearest' });
    this.#glide(mark.el, rect);
  }

  #glide(el, from) {
    const to = el.firstElementChild.getBoundingClientRect();
    this.#motion.animate(el, [{ translate: `${from.left - to.left}px ${from.top - to.top}px` }, { translate: '0 0' }], { spring: 'snappy' });
  }

  // ---- For the sidebar, while a tab is dragged.

  // Where a tab at x, y would be bookmarked, or null: in the open panel, or on the button. Held
  // on the button for a moment, it opens the panel, to choose a place in it.
  target(x, y) {
    const spot = this.#spotAt(x, y);
    if (spot?.folder) return { bookmark: true, parentId: spot.folder, spot };
    if (spot) return { bookmark: true, parentId: this.#model.folder, index: this.#model.indexBefore(spot.before?.node.id ?? null), spot };
    if (!this.#inside(this.button, x, y, 6)) return null;
    const { roots } = this.#host;
    return { bookmark: true, parentId: roots[this.#settings.get('sidebar.bookmarksFolder')] ?? roots.toolbar, spot: { into: this.button } };
  }

  showTarget({ spot }) {
    this.#showSpot(spot);
    if (spot.into !== this.button) this.#unspring();
    else this.#spring ||= setTimeout(() => this.open({ from: this.button, focus: false }), SPRING_MS);
  }

  clearTarget() {
    this.#unspring();
    this.#showSpot(null);
  }

  #unspring() { clearTimeout(this.#spring); this.#spring = 0; }

  async bookmarkTab(tab, { parentId, index }) {
    if (!tab?.url) return null;
    const id = await this.#host.insert({ parentId, url: tab.url, title: tab.title || tab.url, index }).catch(() => null);
    if (id && !this.isOpen) this.nudge();
    return id;
  }

  // The button gives a small bounce: something was put behind it.
  nudge() { this.#motion.animate(this.button, [{ scale: '1.25' }, { scale: '1' }], { spring: 'bouncy' }); }

  // Opens a bookmark as a tab at an absolute tab index.
  openAt(id, { pinned = false, index } = {}) { return this.#host.open(id, { pinned, index }).catch(() => null); }

  dispose() {
    this.close();
    this.#closing?.cancel();
    this.#undo?.dispose();
    this.el.remove();
  }
}

function makeMark(node) {
  const el = node.type === 'separator'
    ? h('span', { class: 'vt-mark-sep', role: 'separator', 'data-id': node.id })
    : h('button', { class: 'vt-mark', type: 'button', tabindex: '-1', 'data-id': node.id, 'data-type': node.type },
      h('span', { class: 'vt-tile' }),
      // For the pointer; the keyboard has Delete, and both have the menu.
      node.type === 'bookmark' ? h('span', { class: 'vt-mark-x', title: 'Remove', 'aria-hidden': 'true' }, icon('close')) : null,
      h('span', { class: 'vt-mark-name' }));
  return { el, node, icons: null, drawn: null, near: false };
}

// Puts a mark's icons on its tile: one for a site, the first few for a folder, or a folder sign
// for one with no sites in it. Nothing while a folder is still being read.
function draw(mark) {
  if (!mark.icons) return;
  const key = mark.icons.join('\n');
  if (mark.drawn === key) return;
  mark.drawn = key;
  const tile = mark.el.firstElementChild;
  tile.classList.toggle('vt-pile', mark.node.type === 'folder' && mark.icons.length > 0);
  if (!mark.icons.length) { tile.replaceChildren(icon('folder')); return; }
  const old = tile.querySelectorAll('img');
  const imgs = mark.icons.map((src, i) => old[i] ?? h('img', { alt: '', draggable: 'false' }));
  tile.replaceChildren(...imgs);
  // In the sites' own colours, as people know them: in one tone many are just a letter (issue #163).
  imgs.forEach((img, i) => setAttr(img, 'src', mark.icons[i]));
}

function setAttr(el, name, value) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
