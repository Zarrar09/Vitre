// The cursor tab launcher. A shortcut opens the most recently used tabs around the
// pointer, as a circle, a tight ring of icons, a list or a stack of page cards. The DOM is
// created on first use and reused.

import { h, icon, letterIcon, pointerIn } from './dom.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { radialLayout, listLayout, stackLayout, nearestByAngle } from '../core/layout.mjs';
import { rankTabs } from '../core/fuzzy.mjs';

const ITEM_SIZE = 56;
// The list: its rows, and the field over them that shows what is typed.
const LIST = { width: 336, row: 40, header: 46, padding: 8, most: 10, fade: 24 };
const AIM_DEADZONE = 34;
// The tight ring: small icon bubbles packed close, so many tabs sit near the pointer.
const RING = { radius: 64, perRing: 9, ringGap: 50, itemSize: 52 };
// Page cards and the preview inside each, in CSS pixels.
const CARD = { width: 220, height: 172, step: 136, shotWidth: 208, shotHeight: 130 };
// Layouts that place tabs around the pointer, aimed at by direction.
const RADIAL = new Set(['circle', 'ring']);
const XHTML = 'http://www.w3.org/1999/xhtml';

export class Launcher {
  #model; #tabs; #settings; #motion; #root; #getPointer;
  #el = null;
  #items = [];
  #tabsShown = [];
  #index = 0;
  #layout = null;
  #pointer = null;
  #restoreFocus = null;
  #closing = null;
  #unsubs = [];
  #marks = new Map();
  #openSeq = 0;
  #ready = false;
  #pendingAdvance = 0;
  // Cards show a window of tabs when there are more than fit; this is its first one.
  #firstCard = 0;
  // Where the list opened. It stays there while it is open, whatever is typed (issue #129).
  #listAt = null;
  // True while the wheel moves the list, so the highlight follows the pointer over it.
  #wheeling = false;
  // The open whose page previews are being drawn, and whether to look again when done.
  #filling = 0;
  #refill = false;

  constructor({ model, settings, motion, root, getPointer = null, newTab = null }) {
    this.#model = model;
    this.#tabs = model.host;
    this.#settings = settings;
    this.#motion = motion;
    this.#root = root;
    this.#getPointer = getPointer;
    this.newTab = newTab ?? (({ background } = {}) => this.#tabs.open({ url: 'about:newtab', title: 'New Tab', background }));
    this.isOpen = false;

    // Remember the last pointer position and when it was seen. Passive, a few numbers only.
    const win = root.ownerDocument.defaultView;
    this.onPointerMove = e => { this.#pointer = { ...pointerIn(win, e), time: Date.now() }; };
    win.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.#unsubs.push(() => win.removeEventListener('pointermove', this.onPointerMove));
    this.#unsubs.push(model.on('change', diff => { if (this.isOpen && (diff.removed.length || diff.added.length)) this.#refresh(); }));
    // Launcher settings apply live, even while it is open.
    this.#unsubs.push(settings.on('*', ({ key }) => {
      if (!this.isOpen || !['launcher.layout', 'launcher.radius', 'launcher.perRing', 'launcher.maxItems'].includes(key)) return;
      this.#el.dataset.layout = settings.get('launcher.layout');
      this.#refresh();
    }));
  }

  get highlighted() { return this.#tabsShown[this.#index] ?? null; }
  get element() { return this.#el; }

  #build() {
    const doc = this.#root.ownerDocument;
    this.input = h('input', {
      class: 'vt-ln-input', type: 'text', placeholder: 'Switch to', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Filter tabs', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'vt-ln-items',
    });
    this.hub = h('button', { class: 'vt-ln-hub vt-glass', tabindex: '-1', title: 'New tab (Shift for background)', 'aria-label': 'New tab' },
      h('span', { class: 'vt-ln-hub-plus', 'aria-hidden': 'true' }, icon('plus')), h('span', { class: 'vt-ln-hub-text' }));
    this.stage = h('div', { class: 'vt-ln-stage', id: 'vt-ln-items', role: 'listbox', 'aria-label': 'Tabs' });
    this.panel = h('div', { class: 'vt-ln-panel vt-glass', 'aria-hidden': 'true' }, icon('search'));
    this.caption = h('div', { class: 'vt-ln-caption vt-glass', 'aria-live': 'polite' });
    this.#el = h('div', { class: 'vt-launcher', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tab launcher', hidden: true },
      h('div', { class: 'vt-ln-backdrop' }), this.panel, this.stage, this.hub, this.caption, this.input);
    this.#root.append(this.#el);

    this.input.addEventListener('keydown', e => this.#onKey(e));
    this.input.addEventListener('input', () => this.#onQuery());
    // Pressing on the launcher must not take focus from the search field. When focus does
    // leave, to the address bar or another window, the launcher gets out of the way.
    this.#el.addEventListener('mousedown', e => { if (e.target !== this.input) e.preventDefault(); });
    this.input.addEventListener('blur', () => { if (this.isOpen && this.#ready) this.close(); });
    this.#el.addEventListener('pointermove', e => this.#onAim(e));
    this.#el.addEventListener('wheel', e => this.#onWheel(e), { passive: false });
    this.stage.addEventListener('scroll', () => this.#onScroll(), { passive: true });
    this.#el.addEventListener('click', e => this.#onClick(e));
    this.#el.addEventListener('auxclick', e => this.#onAuxClick(e));
    this.#el.addEventListener('contextmenu', e => e.preventDefault());
    this.doc = doc;
  }

  // Which tabs to show: most recently used first.
  candidates() {
    return this.#model.mru().slice(0, this.#settings.get('launcher.maxItems'));
  }

  // Opening may wait briefly for the pointer position over web content. Until it is shown,
  // a hotkey press is remembered and a hold-mode release switches straight to the
  // previous tab, so a quick tap behaves like a window switcher.
  async open() {
    if (this.isOpen) return;
    if (!this.#el) this.#build();
    const seq = ++this.#openSeq;
    this.#closing = null;
    this.#ready = false;
    this.#pendingAdvance = 0;
    this.isOpen = true;
    this.#restoreFocus = this.doc.activeElement;
    const external = this.#getPointer ? await this.#getPointer() : null;
    if (seq !== this.#openSeq || !this.isOpen) return;
    this.#el.classList.remove('vt-closing', 'vt-relayout');
    for (const a of this.#el.getAnimations?.() ?? []) a.cancel();
    const box = this.#root.getBoundingClientRect();
    const own = this.#pointer;
    // Use whichever position is newer: over web content the content process knows it,
    // over the browser's own toolbars only the chrome window does.
    const p = (external && (!own || (external.time ?? Infinity) >= own.time) ? external : own) ??
      { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    this.origin = { x: p.x - box.left, y: p.y - box.top };
    this.viewport = { width: box.width, height: box.height };

    this.#el.hidden = false;
    this.#el.dataset.layout = this.#settings.get('launcher.layout');
    this.query = '';
    this.#marks.clear();
    this.#el.classList.remove('vt-searching');
    this.#tabsShown = this.candidates();
    this.#index = this.#tabsShown.length > 1 ? 1 : 0;
    this.#firstCard = 0;
    this.#listAt = null;
    this.#wheeling = false;
    this.input.value = '';
    this.#render({ entering: true });
    this.input.focus({ preventScroll: true });
    this.#ready = true;
    if (this.#pendingAdvance) this.advance(this.#pendingAdvance);
    this.#root.dispatchEvent(new CustomEvent('vitre-launcher', { detail: { open: true } }));
  }

  // True once the launcher is on screen and accepting input.
  get ready() { return this.isOpen && this.#ready; }

  async close({ animate = true } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (!this.#ready) {
      // Closed before it appeared. Cancel the pending open and make sure nothing is left
      // on screen from an earlier close that this open interrupted.
      this.#openSeq++;
      this.#el.hidden = true;
      for (const el of this.#items) el.remove();
      this.#items = [];
      return;
    }
    this.#ready = false;
    // Give focus back now, not after the animation, so typing goes to the page at once.
    if (this.doc.activeElement === this.input) {
      if (this.#restoreFocus?.isConnected && this.#restoreFocus !== this.input) this.#restoreFocus.focus?.({ preventScroll: true });
      if (this.doc.activeElement === this.input) this.input.blur();
    }
    // Let clicks reach the page while the closing animation plays.
    this.#el.classList.add('vt-closing');
    const done = animate ? this.#animateOut() : Promise.resolve();
    this.#closing = done;
    await done;
    if (this.#closing !== done) return;
    this.#el.hidden = true;
    for (const el of this.#items) el.remove();
    this.#items = [];
    this.#root.dispatchEvent(new CustomEvent('vitre-launcher', { detail: { open: false } }));
  }

  toggle() { return this.isOpen ? this.close() : this.open(); }

  // Hotkey pressed while open: move to the next tab, like a window switcher.
  advance(delta = 1) {
    if (!this.#ready) { if (this.isOpen) this.#pendingAdvance += delta; return; }
    if (!this.#tabsShown.length) return;
    this.#highlight((this.#index + delta + this.#tabsShown.length) % this.#tabsShown.length);
  }

  pick(index = this.#index) {
    if (!this.#ready) {
      if (!this.isOpen) return;
      // Released before the launcher appeared: switch without showing it.
      const list = this.candidates();
      const tab = list[Math.min(list.length - 1, (list.length > 1 ? 1 : 0) + this.#pendingAdvance)];
      this.close();
      if (tab) this.#tabs.activate(tab.id);
      return;
    }
    const tab = this.#tabsShown[index];
    if (tab) this.#tabs.activate(tab.id);
    this.close();
  }

  // glide: the tabs that stay move to their new places, as when one closes. Not while typing
  // in the list, where rows passing through each other say nothing.
  #refresh({ glide = true } = {}) {
    this.#el.classList.toggle('vt-relayout', glide);
    this.#tabsShown = this.#filtered();
    this.#index = Math.min(this.#index, Math.max(0, this.#tabsShown.length - 1));
    this.#render({ entering: false });
  }

  // Candidates, narrowed and ranked by the query when there is one. Re-run on every
  // refresh so tabs closed or opened while searching are reflected.
  #filtered() {
    this.#marks.clear();
    if (!this.query) return this.candidates();
    const ranked = rankTabs(this.query, this.candidates());
    for (const r of ranked) this.#marks.set(r.tab.id, r.titleIndices);
    return ranked.map(r => r.tab);
  }

  #render({ entering }) {
    const mode = this.#settings.get('launcher.layout');
    const tabs = this.#tabsShown;
    const old = new Map(this.#items.map(el => [el.dataset.id, el]));
    // Where the list's rows are now, so they can glide from there when a tab closes.
    const glide = mode === 'list' && !entering && this.#el.classList.contains('vt-relayout');
    const tops = glide ? new Map(this.#items.map(el => [el, el.offsetTop])) : null;
    const next = tabs.map((tab, i) => {
      let el = old.get(tab.id);
      old.delete(tab.id);
      if (!el) {
        el = h('div', { class: 'vt-ln-item', role: 'option', 'data-id': tab.id },
          h('span', { class: 'vt-ln-bubble vt-glass' }, h('img', { class: 'vt-ln-icon', alt: '', draggable: 'false' })),
          h('span', { class: 'vt-ln-label' }),
          h('span', { class: 'vt-ln-host' }),
          h('button', { class: 'vt-ln-close', tabindex: '-1', 'aria-label': 'Close tab', title: 'Close tab' }, icon('close')));
        this.stage.append(el);
      }
      const img = el.querySelector('.vt-ln-icon');
      const src = tab.icon || letterIcon(tab);
      showSiteIcon(img, src);
      setMarked(el.querySelector('.vt-ln-label'), tab.title || tab.url, this.#marks.get(tab.id));
      el.querySelector('.vt-ln-host').textContent = hostOf(tab.url);
      el.dataset.index = String(i);
      el.id = `vt-ln-${tab.id}`;
      el.classList.toggle('vt-active-tab', tab.active);
      el.classList.toggle('vt-discarded', tab.discarded);
      if (i < 9) el.dataset.key = String(i + 1); else delete el.dataset.key;
      return el;
    });
    for (const el of old.values()) el.remove();
    this.#items = next;

    if (mode !== 'list') this.#freeStage();
    if (mode === 'list') this.#placeList();
    else if (mode === 'cards') this.#placeCards();
    else this.#placeCircle(mode === 'ring');
    this.#highlight(this.#index, { announce: false, force: true });
    this.#el.classList.toggle('vt-empty', tabs.length === 0);
    if (entering) this.#animateIn();
    for (const el of tops ? next : []) {
      const from = (tops.get(el) ?? el.offsetTop) - el.offsetTop;
      if (from) this.#motion.animate(el, [{ transform: `translateY(${from}px)` }, { transform: 'none' }], { spring: 'snappy' });
    }
  }

  #placeCircle(tight = false) {
    const L = radialLayout({
      count: this.#items.length,
      center: this.origin,
      ...(tight ? RING : {
        radius: this.#settings.get('launcher.radius'),
        perRing: this.#settings.get('launcher.perRing'),
        itemSize: ITEM_SIZE + 24,
      }),
      viewport: this.viewport,
    });
    this.#layout = L;
    this.panel.hidden = true;
    this.hub.hidden = false;
    this.hub.style.transform = `translate(${L.center.x}px, ${L.center.y}px) translate(-50%, -50%)`;
    this.caption.style.transform = `translate(${L.center.x}px, ${L.center.y + L.outer + 18}px) translateX(-50%)`;
    this.#items.forEach((el, i) => {
      const p = L.items[i];
      el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
      el.style.width = '';
      el.style.zIndex = '';
      el.hidden = false;
      el.dataset.ring = String(p.ring);
    });
  }

  // The list is a real scroller over the panel, with the rows in order inside it, so the
  // wheel, a touchpad and the keyboard scroll it as they do any list (issue #129).
  #placeList() {
    const count = this.#items.length;
    const L = listLayout({
      count: Math.max(1, count), anchor: this.origin, itemHeight: LIST.row, width: LIST.width,
      header: LIST.header, padding: LIST.padding, most: LIST.most, viewport: this.viewport, at: this.#listAt,
    });
    this.#listAt ??= { x: L.x, y: L.y };
    this.#layout = { ...L, center: this.origin };
    this.hub.hidden = true;
    this.panel.hidden = false;
    const box = (el, y, height) => Object.assign(el.style, { transform: `translate(${L.x}px, ${y}px)`, width: `${L.width}px`, height: `${height}px` });
    box(this.panel, L.y, L.height);
    box(this.input, L.y, LIST.header);
    box(this.stage, L.y + LIST.header, L.height - LIST.header);
    this.caption.style.transform = `translate(${L.x}px, ${L.y + LIST.header + LIST.padding}px)`;
    this.#items.forEach((el, i) => {
      Object.assign(el.style, { transform: '', width: '', zIndex: '' });
      el.hidden = false;
      if (this.stage.children[i] !== el) this.stage.insertBefore(el, this.stage.children[i] ?? null);
    });
    this.#markMore();
  }

  // The stage covers the window in every layout but the list.
  #freeStage() {
    for (const el of [this.stage, this.input]) Object.assign(el.style, { transform: '', width: '', height: '' });
    delete this.stage.dataset.more;
  }

  // Fades the edge of the list where there are more rows.
  #markMore() {
    const { scrollTop, clientHeight, scrollHeight } = this.stage;
    const above = scrollTop > 2, below = scrollTop + clientHeight < scrollHeight - 2;
    if (above || below) this.stage.dataset.more = above && below ? 'both' : above ? 'above' : 'below';
    else delete this.stage.dataset.more;
  }

  // The wheel moves the rows under a still pointer, which sends no pointer event: the row
  // that is now under it takes the highlight.
  #onScroll() {
    if (!this.#ready || this.#el.dataset.layout !== 'list') return;
    this.#markMore();
    if (!this.#wheeling || !this.#pointer) return;
    const row = this.doc.elementFromPoint(this.#pointer.x, this.#pointer.y)?.closest?.('.vt-ln-item');
    if (row && this.stage.contains(row)) this.#highlight(Number(row.dataset.index));
  }

  // A row of overlapping cards near the pointer, with as many as fit across the window.
  #placeCards({ reveal = true } = {}) {
    const count = this.#items.length;
    const L = stackLayout({ count, anchor: this.origin, cardWidth: CARD.width, cardHeight: CARD.height, step: CARD.step, viewport: this.viewport });
    this.#layout = { ...L, center: this.origin };
    this.hub.hidden = true;
    this.panel.hidden = true;
    let top = this.#firstCard;
    if (reveal) {
      if (this.#index < top) top = this.#index;
      else if (this.#index >= top + L.cols) top = this.#index - L.cols + 1;
    }
    top = Math.max(0, Math.min(top, count - L.cols));
    this.#firstCard = top;
    this.#items.forEach((el, i) => {
      const shown = !!L.items[i - top];
      el.hidden = !shown;
      el.style.width = '';
      if (shown && !el.querySelector('.vt-ln-shot')) {
        const src = el.querySelector('.vt-ln-icon').getAttribute('src');
        const shot = h('img', { class: 'vt-ln-shot-icon', alt: '', draggable: 'false' });
        showSiteIcon(shot, src);
        el.prepend(h('span', { class: 'vt-ln-shot', 'aria-hidden': 'true' }, shot));
      }
    });
    this.#stack();
    this.#fillPreviews();
  }

  // The cards overlap. The highlighted one comes to the front at full size, and the others
  // fall back by their distance from it. Cards after it show their title on the right, the
  // side their neighbour leaves uncovered.
  #stack() {
    const L = this.#layout, top = this.#firstCard;
    this.#items.forEach((el, i) => {
      const p = L.items[i - top];
      if (!p) return;
      const d = Math.abs(i - this.#index);
      el.style.zIndex = String(100 - d);
      el.classList.toggle('vt-after', i > this.#index);
      el.style.transform = `translate(${p.x}px, ${p.y}px) scale(${d ? 0.92 : 1})`;
    });
  }

  // Pictures of the pages on the cards in view, one at a time once the cards are up, so
  // opening stays instant. Each lives in its card and goes when the launcher closes, and an
  // unloaded tab keeps its icon: drawing it would mean loading it again.
  async #fillPreviews() {
    if (!this.#tabs.preview) return;
    const seq = this.#openSeq;
    if (this.#filling === seq) { this.#refill = true; return; }
    this.#filling = seq;
    try {
      do {
        this.#refill = false;
        for (const el of this.#items) {
          if (!this.isOpen || seq !== this.#openSeq || this.#el.dataset.layout !== 'cards') return;
          if (el.hidden || el.dataset.shot) continue;
          el.dataset.shot = 'pending';
          const dpr = this.doc.defaultView.devicePixelRatio || 1;
          const canvas = this.doc.createElementNS(XHTML, 'canvas');
          canvas.className = 'vt-ln-canvas';
          canvas.width = Math.round(CARD.shotWidth * dpr);
          canvas.height = Math.round(CARD.shotHeight * dpr);
          const drawn = await this.#tabs.preview(el.dataset.id, canvas).catch(() => false);
          if (drawn && el.isConnected) el.querySelector('.vt-ln-shot')?.replaceChildren(canvas);
          el.dataset.shot = drawn ? 'drawn' : 'none';
        }
      } while (this.#refill);
    } finally {
      if (this.#filling === seq) this.#filling = 0;
    }
  }

  #onWheel(e) {
    const layout = this.#el.dataset.layout;
    if (!this.#ready) return;
    if (layout === 'list') {
      this.#wheeling = true;
      // Over the page around the list the wheel scrolls the list too.
      if (!this.stage.contains(e.target)) { e.preventDefault(); this.stage.scrollBy({ top: e.deltaY, behavior: 'smooth' }); }
      return;
    }
    if (layout !== 'cards' || !this.#layout?.scrolls) return;
    e.preventDefault();
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (!Math.sign(d)) return;
    this.#firstCard += Math.sign(d);
    this.#placeCards({ reveal: false });
  }

  #highlight(i, { announce = true, force = false } = {}) {
    if (!this.#items.length) {
      this.input.removeAttribute('aria-activedescendant');
      this.hub.querySelector('.vt-ln-hub-text').textContent = '';
      this.caption.textContent = this.query ? `No tabs match \u201c${this.query}\u201d` : 'No tabs';
      return;
    }
    const next = Math.max(0, Math.min(i, this.#items.length - 1));
    // Pointer aim calls this on every move; do no DOM work when nothing changes.
    if (next === this.#index && !force) return;
    this.#index = next;
    this.#items.forEach((el, j) => {
      el.classList.toggle('vt-highlight', j === this.#index);
      el.setAttribute('aria-selected', String(j === this.#index));
    });
    const el = this.#items[this.#index];
    this.input.setAttribute('aria-activedescendant', el.id);
    const tab = this.#tabsShown[this.#index];
    this.caption.textContent = tab.title || tab.url;
    this.hub.querySelector('.vt-ln-hub-text').textContent = this.query || '';
    const layout = this.#el.dataset.layout;
    if (layout === 'list') { if (!this.#wheeling) this.#reveal(el); }
    else if (layout === 'cards') { if (el.hidden) this.#placeCards(); else this.#stack(); }
    if (announce) el.dispatchEvent(new CustomEvent('vitre-highlight', { bubbles: true }));
  }

  // Scrolls the list just far enough to show a row clear of its faded edges.
  #reveal(el) {
    const s = this.stage, pad = LIST.fade;
    const top = el.offsetTop, bottom = top + el.offsetHeight;
    if (top - pad < s.scrollTop) s.scrollTop = top - pad;
    else if (bottom + pad > s.scrollTop + s.clientHeight) s.scrollTop = bottom + pad - s.clientHeight;
  }

  // Typing filters the tabs. The best match is highlighted so Enter opens it.
  #onQuery() {
    this.query = this.input.value.trim();
    this.#el.classList.toggle('vt-searching', !!this.query);
    this.#index = this.query ? 0 : (this.candidates().length > 1 ? 1 : 0);
    this.#wheeling = false;
    this.#refresh({ glide: this.#el.dataset.layout !== 'list' });
  }

  #onKey(e) {
    this.#wheeling = false;
    const circle = RADIAL.has(this.#el.dataset.layout);
    const cards = this.#el.dataset.layout === 'cards';
    const n = this.#items.length;
    const input = this.input;
    // Keys that also edit text only act on tabs when they would do nothing in the field.
    const caretAtEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
    let handled = true;
    switch (e.key) {
      case 'Escape': this.close(); break;
      case 'Enter':
        if ((e.ctrlKey || e.metaKey) && !this.query) this.openNew({ background: e.shiftKey });
        else this.pick();
        break;
      case 'Tab': this.advance(e.shiftKey ? -1 : 1); break;
      case 'ArrowRight': circle ? this.#aimKey(0) : cards ? this.advance(1) : handled = false; break;
      case 'ArrowLeft': circle ? this.#aimKey(Math.PI) : cards ? this.advance(-1) : handled = false; break;
      case 'ArrowDown': circle ? this.#aimKey(Math.PI / 2) : this.advance(1); break;
      case 'ArrowUp': circle ? this.#aimKey(-Math.PI / 2) : this.advance(-1); break;
      case 'Delete': if (caretAtEnd) this.closeTab(this.#index); else handled = false; break;
      case 'Home': if (!input.value) this.#highlight(0); else handled = false; break;
      case 'End': if (!input.value) this.#highlight(n - 1); else handled = false; break;
      default:
        if (!this.input.value && /^[1-9]$/.test(e.key) && Number(e.key) <= n) this.pick(Number(e.key) - 1);
        else handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // Arrow keys in circle mode: move towards the item in that direction from the current one.
  #aimKey(angle) {
    const L = this.#layout;
    if (!L?.items?.length) return;
    const cur = L.items[this.#index];
    const others = L.items.map((p, i) => ({ ...p, i })).filter(p => p.i !== this.#index);
    const ahead = others.filter(p => {
      const a = Math.atan2(p.y - cur.y, p.x - cur.x);
      let d = Math.abs(a - angle) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      return d < Math.PI / 2.2;
    });
    if (!ahead.length) return;
    ahead.sort((a, b) => Math.hypot(a.x - cur.x, a.y - cur.y) - Math.hypot(b.x - cur.x, b.y - cur.y));
    this.#highlight(ahead[0].i);
  }

  // Pointer aim: in circle mode, moving away from the centre highlights the item in that
  // direction. A short move picks from the inner ring; moving further out reaches the
  // outer rings, so every tab can be aimed at without hitting it exactly.
  #onAim(e) {
    if (!this.#ready) return;
    const item = e.target.closest?.('.vt-ln-item');
    if (item) { this.#highlight(Number(item.dataset.index)); return; }
    const L = this.#layout;
    if (!RADIAL.has(this.#el.dataset.layout) || !L?.items?.length) return;
    const box = this.#root.getBoundingClientRect();
    const x = e.clientX - box.left - L.center.x, y = e.clientY - box.top - L.center.y;
    const d = Math.hypot(x, y);
    if (d < AIM_DEADZONE) return;
    const rings = L.items.at(-1).ring + 1;
    const ring = Math.min(rings - 1, Math.max(0, Math.round((d - L.radius) / L.ringGap)));
    const inRing = L.items.map((p, i) => ({ ...p, i })).filter(p => p.ring === ring);
    const j = nearestByAngle(inRing, L.center, Math.atan2(y, x));
    if (j >= 0) this.#highlight(inRing[j].i);
  }

  #onClick(e) {
    if (e.target.closest?.('.vt-ln-hub')) { this.openNew({ background: e.shiftKey }); return; }
    const item = e.target.closest?.('.vt-ln-item');
    // The list's own field and edges are not a click away from it.
    if (!item && (e.target === this.input || e.target === this.stage || e.target.closest?.('.vt-ln-panel'))) return;
    if (!item) { this.close(); return; }
    if (e.target.closest('.vt-ln-close')) { this.closeTab(Number(item.dataset.index)); return; }
    this.pick(Number(item.dataset.index));
  }

  #onAuxClick(e) {
    if (e.button !== 1) return;
    const item = e.target.closest?.('.vt-ln-item');
    if (item) { e.preventDefault(); this.closeTab(Number(item.dataset.index)); }
  }

  // Closes a tab and keeps the launcher open; the ring closes the gap.
  closeTab(index) {
    const tab = this.#tabsShown[index];
    if (!tab) return;
    this.#tabs.close(tab.id);
    if (!this.#model.size) this.close();
  }

  // New tab from the centre. With background, the launcher stays open and gains the tab.
  openNew({ background = false } = {}) {
    this.newTab({ background });
    if (!background) this.close();
  }

  // Animation hooks. droplet.mjs installs the droplet and the plain fallback.
  #animateIn() {
    if (this.#el.dataset.layout === 'list') { this.#listIn(); return; }
    if (this.animateIn) return this.animateIn(this.#items, this.#layout);
    this.#motion.animate(this.#el, [{ opacity: 0 }, { opacity: 1 }], { spring: 'snappy' });
    this.#items.forEach((el, i) => {
      const t = el.style.transform;
      this.#motion.animate(el, [{ opacity: 0, transform: `${t} scale(0.6)` }, { opacity: 1, transform: `${t} scale(1)` }], { spring: 'bouncy', delay: i * 12, fill: 'backwards' });
    });
  }

  // The list grows out of the pointer in one piece: its parts share one origin and one spring.
  #listIn() {
    const origin = `${this.origin.x}px ${this.origin.y}px`;
    for (const el of [this.panel, this.stage, this.input]) {
      el.style.transformOrigin = origin;
      this.#motion.animate(el, [{ opacity: 0, scale: '0.94' }, { opacity: 1, scale: '1' }], { spring: 'snappy' });
    }
  }

  #animateOut() {
    if (this.animateOut) return this.animateOut(this.#items, this.#layout);
    return this.#motion.animate(this.#el, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy', fill: 'forwards' })
      .then(() => this.#el.getAnimations?.().forEach(a => a.cancel()));
  }

  // Used by search to re-run the filter after the query changes.
  rerender() { this.#refresh(); }

  get items() { return this.#items; }
  get tabsShown() { return this.#tabsShown; }
  get layout() { return this.#layout; }
  get index() { return this.#index; }
  setIndex(i) { this.#highlight(i); }

  dispose() {
    for (const u of this.#unsubs) u();
    this.#el?.remove();
  }
}

// Writes text into el with matched characters wrapped in <mark>.
function setMarked(el, text, indices) {
  if (!indices?.length) { el.textContent = text; return; }
  const set = new Set(indices);
  const doc = el.ownerDocument;
  const parts = [];
  let buf = '', inMark = false;
  const flush = () => {
    if (!buf) return;
    if (inMark) { const m = doc.createElementNS('http://www.w3.org/1999/xhtml', 'mark'); m.textContent = buf; parts.push(m); }
    else parts.push(doc.createTextNode(buf));
    buf = '';
  };
  [...text].forEach((ch, i) => {
    if (set.has(i) !== inMark) { flush(); inMark = !inMark; }
    buf += ch;
  });
  flush();
  el.replaceChildren(...parts);
}

function hostOf(url) {
  try { return new URL(url).hostname || url; } catch { return url; }
}
