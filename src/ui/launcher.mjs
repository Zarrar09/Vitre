// The tab launcher. A shortcut opens the most recently used tabs at the pointer; typing narrows
// them. This is what every look of it shares: which tabs, which one is chosen, and what the keys
// and the pointer do. Where the tabs go is up to a look (issue #165): a dial in two sizes
// (launcher-dial.mjs), a list (launcher-list.mjs) or cards (launcher-cards.mjs). The DOM is
// created on first use and reused.
//
// A look has:
//   most                                          how many tabs it shows at once
//   place(items, { origin, viewport, opening })   puts the tabs on the panel
//   highlight(el, index)                          moves the marker to the chosen one
//   key(name, index, count)                       where an arrow key leads, or null
//   enter(items), leave()                         come and go; leave() resolves when it is gone
//   aim(x, y)                                     optional: the tab a point is aimed at, or -1
//   wheel(event)                                  optional
//   hold()                                        optional: called before the tabs change

import { h, pointerIn, setAttr } from './dom.mjs';
import { icon } from './icon.mjs';
import { showContainer, showSiteIcon } from './site-icon.mjs';
import { DialLook, DIALS } from './launcher-dial.mjs';
import { ListLook } from './launcher-list.mjs';
import { CardsLook } from './launcher-cards.mjs';
import { Droplet } from './droplet.mjs';
import { isHomePage, siteOf } from '../core/address.mjs';
import { rankTabs } from '../core/fuzzy.mjs';

const KEYS_SHOWN = 9;      // 1 to 9 pick a tab

export class Launcher {
  #model; #tabs; #settings; #motion; #root; #getPointer;
  #el = null;
  #parts = null;
  #looks = {};
  #look = null;
  #droplet = null;
  #items = [];
  #shown = [];             // the tabs, in the order of the items
  #index = 0;
  #query = '';
  #marks = new Map();      // tab id -> which letters of its title match
  #pointer = null;
  #restoreFocus = null;
  #closing = null;
  #openSeq = 0;
  #ready = false;
  #pendingAdvance = 0;
  #unsubs = [];

  constructor({ model, settings, motion, root, getPointer = null, newTab = null }) {
    this.#model = model;
    this.#tabs = model.host;
    this.#settings = settings;
    this.#motion = motion;
    this.#root = root;
    this.#getPointer = getPointer;
    this.newTab = newTab ?? (({ background } = {}) => this.#tabs.open({ url: 'about:newtab', title: 'Home', background }));
    this.isOpen = false;

    // Remember the last pointer position and when it was seen. Passive, a few numbers only.
    const win = root.ownerDocument.defaultView;
    const onMove = e => { this.#pointer = { ...pointerIn(win, e), time: Date.now() }; };
    win.addEventListener('pointermove', onMove, { passive: true });
    this.#unsubs.push(() => win.removeEventListener('pointermove', onMove));
    this.#unsubs.push(model.on('change', diff => {
      if (this.ready && (diff.removed.length || diff.added.length)) this.#refresh();
      else if (this.isOpen) for (const id of diff.changed) this.#redraw(model.get(id));
    }));
    // The look can change while it is open.
    this.#unsubs.push(settings.on('launcher.layout', () => { if (this.ready) this.#show({ entering: false }); }));
  }

  // True once the launcher is on screen and accepting input.
  get ready() { return this.isOpen && this.#ready; }
  get element() { return this.#el; }
  get panel() { return this.isOpen ? this.#parts?.panel ?? null : null; }
  get items() { return this.#items; }
  get index() { return this.#index; }
  setIndex(i) { this.#highlight(i); }

  // The tabs to choose from: most recently used first.
  candidates() { return this.#model.mru(); }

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
    this.#restoreFocus = this.#el.ownerDocument.activeElement;
    const external = this.#getPointer ? await this.#getPointer() : null;
    if (seq !== this.#openSeq || !this.isOpen) return;
    const box = this.#root.getBoundingClientRect();
    const own = this.#pointer;
    // Use whichever position is newer: over web content the content process knows it,
    // over the browser's own toolbars only the chrome window does.
    const p = (external && (!own || (external.time ?? Infinity) >= own.time) ? external : own) ??
      { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    this.origin = { x: p.x - box.left, y: p.y - box.top };
    this.viewport = { width: box.width, height: box.height };

    this.#query = this.#parts.input.value = '';
    this.#index = this.candidates().length > 1 ? 1 : 0;
    this.#show({ entering: true });
    this.#parts.input.focus({ preventScroll: true });
    this.#ready = true;
    if (this.#pendingAdvance) this.advance(this.#pendingAdvance);
    this.#root.dispatchEvent(new CustomEvent('vitre-launcher', { detail: { open: true } }));
  }

  async close({ animate = true } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (!this.#ready) {
      // Closed before it appeared. Cancel the pending open and make sure nothing is left
      // on screen from an earlier close that this open interrupted.
      this.#openSeq++;
      this.#clear();
      return;
    }
    this.#ready = false;
    // Give focus back now, not after the animation, so typing goes to the page at once.
    const doc = this.#el.ownerDocument, { input } = this.#parts;
    if (doc.activeElement === input) {
      if (this.#restoreFocus?.isConnected && this.#restoreFocus !== input) this.#restoreFocus.focus?.({ preventScroll: true });
      if (doc.activeElement === input) input.blur();
    }
    // Let clicks reach the page while the closing animation plays.
    this.#el.classList.add('vt-closing');
    const gone = this.#look.leave();
    const done = this.#closing = animate ? gone : Promise.resolve();
    await done;
    if (this.#closing !== done) return;
    this.#clear();
    this.#root.dispatchEvent(new CustomEvent('vitre-launcher', { detail: { open: false } }));
  }

  // Hotkey pressed while open: move to the next tab, like a window switcher.
  advance(delta = 1) {
    if (!this.#ready) { if (this.isOpen) this.#pendingAdvance += delta; return; }
    const count = this.#shown.length;
    if (count) this.#highlight((this.#index + delta + count) % count);
  }

  pick(index = this.#index) {
    // Released before the launcher appeared: switch without showing it.
    const early = this.isOpen && !this.#ready;
    if (!this.isOpen) return;
    const list = early ? this.candidates() : this.#shown;
    const tab = list[early ? Math.min(list.length - 1, (list.length > 1 ? 1 : 0) + this.#pendingAdvance) : index];
    this.close();
    if (tab) this.#tabs.activate(tab.id);
  }

  // Puts a tab beside the page in front instead of in its place (issue #50).
  pickBeside(index = this.#index) {
    const tab = this.#shown[index], front = this.#model.active();
    if (!this.#ready || !tab) return;
    if (!front || !this.#tabs.split || this.#tabs.splitOf(front.id).ids.includes(tab.id)) { this.pick(index); return; }
    this.close();
    this.#tabs.split(front.id, tab.id);
  }

  // Closes a tab and keeps the launcher open; the others close the gap.
  closeTab(index) {
    const tab = this.#shown[index];
    if (!tab) return;
    this.#tabs.close(tab.id);
    if (!this.#model.size) this.close();
  }

  // With background, the launcher stays open and gains the tab.
  openNew({ background = false } = {}) {
    this.newTab({ background });
    if (!background) this.close();
  }

  // ---- What is on screen

  #build() {
    const input = h('input', {
      class: 'vt-ln-input', type: 'text', placeholder: 'Switch to', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Filter tabs', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'vt-ln-items',
    });
    const spot = h('div', { class: 'vt-ln-spot', 'aria-hidden': 'true' });
    const stage = h('div', { class: 'vt-ln-stage', id: 'vt-ln-items', role: 'listbox', 'aria-label': 'Tabs' }, spot);
    // The middle of the dial: what is typed, the chosen tab and a new one.
    const typed = h('span', { class: 'vt-ln-typed', dir: 'auto' }), title = h('span', { class: 'vt-ln-title', dir: 'auto' }), host = h('span', { class: 'vt-ln-where' });
    const plus = h('button', { class: 'vt-ln-new', type: 'button', tabindex: '-1', title: 'New tab (Shift for background)', 'aria-label': 'New tab' }, icon('plus'));
    const count = h('span', { class: 'vt-ln-count' });
    const none = h('div', { class: 'vt-ln-none', role: 'status' });
    const panel = h('div', { class: 'vt-ln-panel vt-glass' },
      h('label', { class: 'vt-ln-head' }, icon('search'), input, count), h('div', { class: 'vt-ln-middle' }, typed, title, host, plus), stage, none);
    const name = h('span', { class: 'vt-ln-name vt-glass', dir: 'auto' });
    const below = h('div', { class: 'vt-ln-below', 'aria-hidden': 'true' }, name);
    this.#parts = { panel, stage, spot, input, count, typed, title, host, none, below, name };
    this.input = input;
    this.#el = h('div', { class: 'vt-launcher', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tab launcher', hidden: true },
      h('div', { class: 'vt-ln-backdrop' }), below, panel);
    this.#root.append(this.#el);

    input.addEventListener('keydown', e => this.#onKey(e));
    input.addEventListener('input', () => this.#onQuery());
    // Pressing on the launcher must not take focus from the search field. When focus does
    // leave, to the address bar or another window, the launcher gets out of the way.
    this.#el.addEventListener('mousedown', e => { if (e.target !== input) e.preventDefault(); });
    input.addEventListener('blur', () => { if (this.ready) this.close(); });
    this.#el.addEventListener('pointermove', e => this.#onAim(e));
    this.#el.addEventListener('wheel', e => { if (this.#ready) this.#look.wheel?.(e); }, { passive: false });
    this.#el.addEventListener('click', e => this.#onClick(e));
    this.#el.addEventListener('auxclick', e => this.#onAuxClick(e));
    this.#el.addEventListener('contextmenu', e => e.preventDefault());
  }

  #lookNamed(name) {
    const parts = this.#parts, motion = this.#motion;
    const inPanel = { motion, choose: i => this.#highlight(i), pointer: () => this.#pointer };
    this.#droplet ??= new Droplet({ settings: this.#settings, motion, host: () => this.#el });
    return this.#looks[name] ??= {
      circle: () => new DialLook(parts, { motion, droplet: this.#droplet, size: DIALS.circle }),
      ring: () => new DialLook(parts, { motion, droplet: this.#droplet, size: DIALS.ring }),
      list: () => new ListLook(parts, inPanel),
      cards: () => new CardsLook(parts, { ...inPanel, preview: this.#tabs.preview ? (id, canvas) => this.#tabs.preview(id, canvas) : null }),
    }[name]();
  }

  // Puts the launcher on screen in the look that is set, from nothing.
  #show({ entering }) {
    this.#clear();
    const name = this.#settings.get('launcher.layout');
    this.#look = this.#lookNamed(name);
    this.#el.dataset.layout = name;
    this.#el.hidden = false;
    this.#render({ opening: true });
    if (entering) this.#look.enter(this.#items);
  }

  // Takes everything off it, and any animation with it.
  #clear() {
    this.#el.hidden = true;
    this.#el.classList.remove('vt-closing');
    this.#droplet?.stop();
    const { panel, stage, spot, below } = this.#parts;
    for (const { style } of [panel, stage, spot, below]) style.cssText = '';   // the next look has its own
    for (const part of [panel, below]) for (const a of part.getAnimations?.() ?? []) a.cancel();
    for (const el of this.#items) el.remove();
    this.#items = [];
  }

  // The tabs changed. glide: those that stay move to their new places, as when one closes. Not
  // while typing, where tabs passing through each other say nothing.
  #refresh({ glide = true } = {}) {
    if (glide) this.#look.hold?.();
    this.#el.toggleAttribute('data-glide', glide);
    this.#render();
  }

  #render({ opening = false } = {}) {
    const found = this.#found();
    this.#shown = found.slice(0, this.#look.most);
    const old = new Map(this.#items.map(el => [el.dataset.id, el]));
    this.#items = this.#shown.map((tab, i) => {
      const el = old.get(tab.id) ?? this.#makeItem(tab);
      old.delete(tab.id);
      this.#fillItem(el, tab, i);
      return el;
    });
    for (const el of old.values()) el.remove();
    const count = this.#items.length;
    this.#el.toggleAttribute('data-empty', !count);
    this.#parts.count.textContent = String(found.length);
    this.#parts.none.textContent = this.#query ? `No tabs match \u201c${this.#query}\u201d` : 'No tabs';
    this.#look.place(this.#items, { origin: this.origin, viewport: this.viewport, opening });
    this.#index = Math.max(0, Math.min(this.#index, count - 1));
    this.#highlight(this.#index, { force: true });
  }

  // A tab got its title or its icon, as one does that was still loading: the same place, drawn again.
  #redraw(tab) {
    const i = this.#shown.findIndex(shown => shown.id === tab?.id);
    if (i < 0 || !this.#items[i]) return;
    if (this.#shown[i].title !== tab.title) this.#marks.delete(tab.id);   // they were for the old one
    this.#shown[i] = tab;
    this.#fillItem(this.#items[i], tab, i);
    if (i === this.#index) this.#write(tab);
  }

  // Candidates, narrowed and ranked by what is typed. Run again on every refresh, so tabs closed
  // or opened while searching are reflected.
  #found() {
    this.#marks.clear();
    if (!this.#query) return this.candidates();
    const ranked = rankTabs(this.#query, this.candidates());
    for (const r of ranked) this.#marks.set(r.tab.id, r.titleIndices);
    return ranked.map(r => r.tab);
  }

  // The same parts for every look; launcher.css leaves out what one has no use for.
  #makeItem(tab) {
    const el = h('div', { class: 'vt-ln-item', role: 'option', id: `vt-ln-${tab.id}`, 'data-id': tab.id },
      h('span', { class: 'vt-ln-page', 'aria-hidden': 'true' }, h('img', { class: 'vt-ln-page-icon', alt: '', draggable: 'false' })),
      h('span', { class: 'vt-tile' }, h('img', { class: 'vt-ln-icon', alt: '', draggable: 'false' })),
      h('span', { class: 'vt-ln-text' }, h('span', { class: 'vt-ln-label', dir: 'auto' }), h('span', { class: 'vt-ln-host' })),
      h('button', { class: 'vt-ln-close', type: 'button', tabindex: '-1', 'aria-label': 'Close tab', title: 'Close tab' }, icon('close')));
    this.#parts.stage.append(el);
    return el;
  }

  #fillItem(el, tab, i) {
    showSiteIcon(el.querySelector('.vt-ln-icon'), tab);
    showContainer(el.querySelector('.vt-tile'), tab);
    if (this.#el.dataset.layout === 'cards') {
      showSiteIcon(el.querySelector('.vt-ln-page-icon'), tab);
      el.toggleAttribute('data-home', isHomePage(tab.url) && !tab.written);
    }
    const title = tab.title || tab.url, site = siteOf(tab.url);
    setMarked(el.querySelector('.vt-ln-label'), title, this.#marks.get(tab.id));
    el.querySelector('.vt-ln-host').textContent = site;
    // Not every look draws the words, and a screen reader would read the close button with them.
    setAttr(el, 'aria-label', [title, site].filter(Boolean).join(', '));
    el.dataset.index = String(i);
    if (i < KEYS_SHOWN && !this.#query) el.dataset.key = String(i + 1); else delete el.dataset.key;
    el.classList.toggle('vt-active-tab', tab.active);
    el.classList.toggle('vt-discarded', tab.discarded);
  }

  // The words in the middle of the dial and under the cards.
  #write(tab) {
    const { typed, title, host, name, none } = this.#parts;
    typed.textContent = this.#query;
    title.textContent = name.textContent = tab ? tab.title || tab.url : none.textContent;
    host.textContent = tab ? siteOf(tab.url) : '';
  }

  #highlight(i, { force = false } = {}) {
    const { input } = this.#parts;
    const tab = this.#shown[i];
    // Pointer aim calls this on every move; do no DOM work when nothing changes.
    if (i === this.#index && !force) return;
    this.#write(tab);
    if (!tab) { input.removeAttribute('aria-activedescendant'); return; }
    this.#index = i;
    this.#items.forEach((el, j) => {
      el.classList.toggle('vt-highlight', j === i);
      el.setAttribute('aria-selected', String(j === i));
    });
    const el = this.#items[i];
    input.setAttribute('aria-activedescendant', el.id);
    this.#look.highlight(el, i);
  }

  // ---- Input

  // Typing filters the tabs. The best match is highlighted so Enter opens it.
  #onQuery() {
    this.#query = this.#parts.input.value.trim();
    this.#index = !this.#query && this.candidates().length > 1 ? 1 : 0;
    this.#look.wheeling = false;
    this.#refresh({ glide: false });
  }

  #onKey(e) {
    const { input } = this.#parts;
    const count = this.#items.length;
    this.#look.wheeling = false;
    // Keys that also edit text only act on tabs when they would do nothing in the field.
    const caretAtEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
    const act = {
      Escape: () => this.close(),
      Enter: () => ((e.ctrlKey || e.metaKey) && !this.#query ? this.openNew({ background: e.shiftKey }) : e.shiftKey ? this.pickBeside() : this.pick()),
      Tab: () => this.advance(e.shiftKey ? -1 : 1),
      Delete: caretAtEnd && (() => this.closeTab(this.#index)),
      Home: !input.value && (() => this.#highlight(0)),
      End: !input.value && (() => this.#highlight(count - 1)),
    }[e.key] || this.#numberKey(e.key) || this.#arrowKey(e.key);
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  }

  #numberKey(key) {
    const i = /^[1-9]$/.test(key) && !this.#parts.input.value ? Number(key) - 1 : -1;
    return i >= 0 && i < this.#items.length ? () => this.pick(i) : null;
  }

  #arrowKey(key) {
    const to = this.#items.length ? this.#look.key(key, this.#index, this.#items.length) : null;
    return to === null ? null : () => this.#highlight(to);
  }

  #onAim(e) {
    if (!this.#ready || !this.#items.length) return;
    const item = e.target.closest?.('.vt-ln-item');
    if (item) { this.#highlight(Number(item.dataset.index)); return; }
    if (!this.#look.aim || e.target.closest?.('button')) return;
    const box = this.#root.getBoundingClientRect();
    const i = this.#look.aim(e.clientX - box.left, e.clientY - box.top);
    if (i >= 0) this.#highlight(i);
  }

  #onClick(e) {
    const { target } = e;
    if (target.closest('.vt-ln-new')) { this.openNew({ background: e.shiftKey }); return; }
    const item = target.closest('.vt-ln-item');
    if (item && target.closest('.vt-ln-close')) this.closeTab(Number(item.dataset.index));
    else if (item) this[e.shiftKey ? 'pickBeside' : 'pick'](Number(item.dataset.index));
    // On the dial everything is aimed at a tab, and its middle names the one it is.
    else if (this.#look.aim && this.#parts.panel.contains(target)) this[e.shiftKey ? 'pickBeside' : 'pick']();
    else if (!this.#parts.panel.contains(target)) this.close();
  }

  #onAuxClick(e) {
    const item = e.button === 1 && e.target.closest?.('.vt-ln-item');
    if (item) { e.preventDefault(); this.closeTab(Number(item.dataset.index)); }
  }

  dispose() {
    for (const u of this.#unsubs) u();
    this.#droplet?.dispose();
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
    if (inMark) { const mark = doc.createElementNS('http://www.w3.org/1999/xhtml', 'mark'); mark.textContent = buf; parts.push(mark); }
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
