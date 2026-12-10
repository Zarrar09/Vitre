// The cursor tab launcher. A shortcut opens the most recently used tabs around the
// pointer, as a circle or a list. The DOM is created on first use and reused.

import { h, icon } from './dom.mjs';
import { radialLayout, listLayout, nearestByAngle } from '../core/layout.mjs';
import { rankTabs } from '../core/fuzzy.mjs';

const ITEM_SIZE = 56;
const LIST_ROW = 40;
const AIM_DEADZONE = 34;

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

  constructor({ model, settings, motion, root, getPointer = null, newTab = null }) {
    this.#model = model;
    this.#tabs = model.host;
    this.#settings = settings;
    this.#motion = motion;
    this.#root = root;
    this.#getPointer = getPointer;
    this.newTab = newTab ?? (({ background } = {}) => this.#tabs.open({ url: 'about:newtab', title: 'New Tab', background }));
    this.isOpen = false;

    // Remember the last pointer position. Passive, and only a number pair is stored.
    const win = root.ownerDocument.defaultView;
    this.onPointerMove = e => { this.#pointer = { x: e.clientX, y: e.clientY }; };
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
      class: 'vt-ln-input', type: 'text', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Filter tabs', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'vt-ln-items',
    });
    this.hub = h('button', { class: 'vt-ln-hub vt-glass', tabindex: '-1', title: 'New tab (Shift for background)', 'aria-label': 'New tab' },
      h('span', { class: 'vt-ln-hub-plus', 'aria-hidden': 'true' }, icon('plus')), h('span', { class: 'vt-ln-hub-text' }));
    this.stage = h('div', { class: 'vt-ln-stage', id: 'vt-ln-items', role: 'listbox', 'aria-label': 'Tabs' });
    this.panel = h('div', { class: 'vt-ln-panel vt-glass', 'aria-hidden': 'true' });
    this.caption = h('div', { class: 'vt-ln-caption vt-glass', 'aria-live': 'polite' });
    this.#el = h('div', { class: 'vt-launcher', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tab launcher', hidden: true },
      h('div', { class: 'vt-ln-backdrop' }), this.panel, this.stage, this.hub, this.caption, this.input);
    this.#root.append(this.#el);

    this.input.addEventListener('keydown', e => this.#onKey(e));
    this.input.addEventListener('input', () => this.#onQuery());
    this.input.addEventListener('blur', () => { if (this.isOpen && !this.#el.matches(':focus-within')) setTimeout(() => this.isOpen && this.input.focus(), 0); });
    this.#el.addEventListener('pointermove', e => this.#onAim(e));
    this.#el.addEventListener('click', e => this.#onClick(e));
    this.#el.addEventListener('auxclick', e => this.#onAuxClick(e));
    this.#el.addEventListener('contextmenu', e => e.preventDefault());
    this.doc = doc;
  }

  // Which tabs to show: most recently used first.
  candidates() {
    return this.#model.mru().slice(0, this.#settings.get('launcher.maxItems'));
  }

  async open() {
    if (this.isOpen) return;
    if (!this.#el) this.#build();
    this.#closing = null;
    this.isOpen = true;
    this.#el.classList.remove('vt-closing', 'vt-relayout');
    this.#restoreFocus = this.doc.activeElement;
    const external = this.#getPointer ? await this.#getPointer() : null;
    const box = this.#root.getBoundingClientRect();
    const p = external ?? this.#pointer ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    this.origin = { x: p.x - box.left, y: p.y - box.top };
    this.viewport = { width: box.width, height: box.height };

    this.#el.hidden = false;
    this.#el.dataset.layout = this.#settings.get('launcher.layout');
    this.query = '';
    this.filter = null;
    this.#marks.clear();
    this.#el.classList.remove('vt-searching');
    this.#tabsShown = this.candidates();
    this.#index = this.#tabsShown.length > 1 ? 1 : 0;
    this.#render({ entering: true });
    this.input.value = '';
    this.input.focus({ preventScroll: true });
    this.#root.dispatchEvent(new CustomEvent('vitre-launcher', { detail: { open: true } }));
  }

  async close({ animate = true } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    // Let clicks reach the page while the closing animation plays.
    this.#el.classList.add('vt-closing');
    const done = animate ? this.#animateOut() : Promise.resolve();
    this.#closing = done;
    await done;
    if (this.#closing !== done) return;
    this.#el.hidden = true;
    for (const el of this.#items) el.remove();
    this.#items = [];
    if (this.#restoreFocus?.isConnected && this.doc.activeElement === this.input) this.#restoreFocus.focus?.({ preventScroll: true });
    this.#root.dispatchEvent(new CustomEvent('vitre-launcher', { detail: { open: false } }));
  }

  toggle() { return this.isOpen ? this.close() : this.open(); }

  // Hotkey pressed while open: move to the next tab, like a window switcher.
  advance(delta = 1) {
    if (!this.#tabsShown.length) return;
    this.#highlight((this.#index + delta + this.#tabsShown.length) % this.#tabsShown.length);
  }

  pick(index = this.#index) {
    const tab = this.#tabsShown[index];
    if (tab) this.#tabs.activate(tab.id);
    this.close();
  }

  #refresh() {
    this.#el.classList.add('vt-relayout');
    this.#tabsShown = this.#filtered();
    this.#index = Math.min(this.#index, Math.max(0, this.#tabsShown.length - 1));
    this.#render({ entering: false });
  }

  // Overridden by search; the base launcher shows every candidate.
  #filtered() { return this.filter ? this.filter(this.candidates()) : this.candidates(); }

  #render({ entering }) {
    const mode = this.#settings.get('launcher.layout');
    const tabs = this.#tabsShown;
    const old = new Map(this.#items.map(el => [el.dataset.id, el]));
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
      if (tab.icon) img.setAttribute('src', tab.icon); else img.removeAttribute('src');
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

    if (mode === 'list') this.#placeList(); else this.#placeCircle();
    this.#highlight(this.#index, { announce: false });
    this.#el.classList.toggle('vt-empty', tabs.length === 0);
    if (entering) this.#animateIn();
  }

  #placeCircle() {
    const L = radialLayout({
      count: this.#items.length,
      center: this.origin,
      radius: this.#settings.get('launcher.radius'),
      perRing: this.#settings.get('launcher.perRing'),
      itemSize: ITEM_SIZE + 24,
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
      el.hidden = false;
      el.dataset.ring = String(p.ring);
    });
  }

  #placeList() {
    const L = listLayout({ count: this.#items.length, anchor: this.origin, itemHeight: LIST_ROW, width: 320, viewport: this.viewport });
    this.#layout = { ...L, center: this.origin };
    this.hub.hidden = true;
    this.panel.hidden = false;
    Object.assign(this.panel.style, { transform: `translate(${L.x}px, ${L.y}px)`, width: `${L.width}px`, height: `${L.height}px` });
    this.caption.style.transform = `translate(${L.x}px, ${L.y + L.height + 10}px)`;
    this.#items.forEach((el, i) => {
      const p = L.items[i];
      el.hidden = !p;
      if (p) el.style.transform = `translate(${p.x + 8}px, ${p.y}px)`;
      el.style.width = `${L.width - 16}px`;
    });
  }

  #highlight(i, { announce = true } = {}) {
    if (!this.#items.length) {
      this.input.removeAttribute('aria-activedescendant');
      this.hub.querySelector('.vt-ln-hub-text').textContent = '';
      this.caption.textContent = this.query ? `No tabs match \u201c${this.query}\u201d` : 'No tabs';
      return;
    }
    this.#index = Math.max(0, Math.min(i, this.#items.length - 1));
    this.#items.forEach((el, j) => {
      el.classList.toggle('vt-highlight', j === this.#index);
      el.setAttribute('aria-selected', String(j === this.#index));
    });
    const el = this.#items[this.#index];
    this.input.setAttribute('aria-activedescendant', el.id);
    const tab = this.#tabsShown[this.#index];
    this.caption.textContent = tab.title || tab.url;
    this.hub.querySelector('.vt-ln-hub-text').textContent = this.query || '';
    if (this.#el.dataset.layout === 'list') el.scrollIntoView?.({ block: 'nearest' });
    if (announce) el.dispatchEvent(new CustomEvent('vitre-highlight', { bubbles: true }));
  }

  // Typing filters the tabs. The best match is highlighted so Enter opens it.
  #onQuery() {
    const q = this.input.value;
    this.query = q.trim();
    this.#marks.clear();
    if (this.query) {
      const ranked = rankTabs(this.query, this.candidates());
      for (const r of ranked) this.#marks.set(r.tab.id, r.titleIndices);
      this.filter = () => ranked.map(r => r.tab);
    } else {
      this.filter = null;
    }
    this.#el.classList.toggle('vt-searching', !!this.query);
    this.#index = this.query ? 0 : (this.candidates().length > 1 ? 1 : 0);
    this.#refresh();
  }

  #onKey(e) {
    const circle = this.#el.dataset.layout !== 'list';
    const n = this.#items.length;
    let handled = true;
    switch (e.key) {
      case 'Escape': this.close(); break;
      case 'Enter':
        if ((e.ctrlKey || e.metaKey) && !this.query) this.openNew({ background: e.shiftKey });
        else this.pick();
        break;
      case 'Tab': this.advance(e.shiftKey ? -1 : 1); break;
      case 'ArrowRight': circle ? this.#aimKey(0) : handled = false; break;
      case 'ArrowLeft': circle ? this.#aimKey(Math.PI) : handled = false; break;
      case 'ArrowDown': circle ? this.#aimKey(Math.PI / 2) : this.advance(1); break;
      case 'ArrowUp': circle ? this.#aimKey(-Math.PI / 2) : this.advance(-1); break;
      case 'Delete': this.closeTab(this.#index); break;
      case 'Home': this.#highlight(0); break;
      case 'End': this.#highlight(n - 1); break;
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

  // Pointer aim: in circle mode, moving away from the centre highlights the item in that direction.
  #onAim(e) {
    const item = e.target.closest?.('.vt-ln-item');
    if (item) { this.#highlight(Number(item.dataset.index)); return; }
    const L = this.#layout;
    if (this.#el.dataset.layout === 'list' || !L?.items?.length) return;
    const box = this.#root.getBoundingClientRect();
    const x = e.clientX - box.left - L.center.x, y = e.clientY - box.top - L.center.y;
    if (Math.hypot(x, y) < AIM_DEADZONE) return;
    const i = nearestByAngle(L.items.filter(p => p.ring === 0), L.center, Math.atan2(y, x));
    if (i >= 0) this.#highlight(i);
  }

  #onClick(e) {
    if (e.target.closest?.('.vt-ln-hub')) { this.openNew({ background: e.shiftKey }); return; }
    const item = e.target.closest?.('.vt-ln-item');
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
    if (this.animateIn) return this.animateIn(this.#items, this.#layout);
    this.#motion.animate(this.#el, [{ opacity: 0 }, { opacity: 1 }], { spring: 'snappy' });
    this.#items.forEach((el, i) => {
      const t = el.style.transform;
      this.#motion.animate(el, [{ opacity: 0, transform: `${t} scale(0.6)` }, { opacity: 1, transform: `${t} scale(1)` }], { spring: 'bouncy', delay: i * 12 });
    });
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
