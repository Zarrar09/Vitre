// Ctrl+Tab switcher. Holding Ctrl and pressing Tab steps through the tabs, most recently
// used first, with a small glass overlay in the middle of the window. Releasing Ctrl
// switches to the highlighted tab, Escape cancels. A quick tap shows nothing and flips
// to the tab used before the current one.

import { switchOrder } from '../core/notch-tabs.mjs';
import { h } from './dom.mjs';
import { shortAddress } from '../core/address.mjs';
import { showContainer, showSiteIcon } from './site-icon.mjs';

// How long Ctrl must stay down before the overlay appears.
export const SHOW_DELAY = 150;
// The most cards in the overlay at once, fewer where the window is narrow. More tabs scroll
// through this window.
export const VISIBLE = 7;
const CARD = 102, AROUND = 82;   // a card with its gap, and what is beside them, in switcher.css
export const cardsThatFit = width => Math.min(VISIBLE, Math.max(3, Math.floor((width - AROUND) / CARD)));

// The stepping logic, kept free of the DOM so it can be tested on its own.
// ids is the cycle order with the current tab first.
export class TabCycle {
  #ids; #index = 0;

  constructor(ids) { this.#ids = [...ids]; }

  get ids() { return this.#ids; }
  get index() { return this.#index; }
  get current() { return this.#ids[this.#index] ?? null; }

  // Moves one step forward (1) or back (-1), wrapping at both ends.
  step(dir = 1) {
    const count = this.#ids.length;
    if (count) this.#index = (((this.#index + dir) % count) + count) % count;
    return this.current;
  }

  // Follows a new list of ids, for example after a tab closed, keeping the highlight if it still exists.
  update(ids) {
    const keep = this.current;
    this.#ids = [...ids];
    const index = keep == null ? -1 : this.#ids.indexOf(keep);
    this.#index = index >= 0 ? index : Math.min(this.#index, Math.max(0, this.#ids.length - 1));
  }

  // The slice of ids to show, at most size long, with the highlight inside it.
  window(size = VISIBLE) {
    const count = this.#ids.length;
    if (count <= size) return { start: 0, ids: this.#ids };
    const start = Math.min(Math.max(0, this.#index - Math.floor(size / 2)), count - size);
    return { start, ids: this.#ids.slice(start, start + size) };
  }
}

export class Switcher {
  #model; #settings; #motion; #root;
  #el = null;
  #cycle = null;
  #timer = null;
  #shown = false;
  #win;
  #unsubs = [];
  #cards = new Map();

  constructor({ model, settings, motion, root }) {
    this.#model = model;
    this.#settings = settings;
    this.#motion = motion;
    this.#root = root;
    this.#win = root.ownerDocument.defaultView;
    this.onKey = e => this.#onKey(e);
    this.onBlur = () => this.cancel();
    this.#unsubs.push(model.on('change', diff => {
      if (this.#cycle && (diff.added.length || diff.removed.length || diff.changed.length)) this.#sync();
    }));
  }

  // Vitre handles Ctrl+Tab only in recent order; otherwise Firefox keeps it.
  get enabled() { return this.#settings.get('tabs.ctrlTabOrder') === 'recent'; }
  get isActive() { return this.#cycle != null; }
  get isShown() { return this.#shown; }
  get highlighted() { return this.#cycle?.current ?? null; }

  // The tabs of this space, or of all of them (issue #164). Notch tabs are always among them.
  #ids() {
    const model = this.#model;
    return switchOrder(this.#settings.get('tabs.ctrlTabSpaces') === 'all' ? model.allMru() : model.mru(), model.all());
  }

  // One press of the shortcut. The first press starts a cycle, later ones step it.
  press(back = false) {
    if (!this.#cycle) {
      const ids = this.#ids();
      if (ids.length < 2) return;
      this.#cycle = new TabCycle(ids);
      this.#win.addEventListener('keydown', this.onKey, true);
      this.#win.addEventListener('blur', this.onBlur);
      this.#timer = this.#win.setTimeout(() => this.#show(), SHOW_DELAY);
    }
    this.#cycle.step(back ? -1 : 1);
    if (this.#shown) this.#render();
  }

  // Ctrl released: switch to the highlighted tab.
  commit() {
    const id = this.#cycle?.current;
    const active = this.#model.active()?.id;
    this.#end();
    if (id != null && id !== active) this.#model.host.activate(id);
  }

  cancel() { this.#end(); }

  #end() {
    if (!this.#cycle) return;
    this.#cycle = null;
    this.#win.clearTimeout(this.#timer);
    this.#timer = null;
    this.#win.removeEventListener('keydown', this.onKey, true);
    this.#win.removeEventListener('blur', this.onBlur);
    if (this.#shown) {
      this.#shown = false;
      this.#el.hidden = true;
      this.said.textContent = '';                      // so the same tab is said again next time
      this.#el.getAnimations?.().forEach(a => a.cancel());
    }
  }

  #onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.cancel();
    }
  }

  #build() {
    this.list = h('div', { class: 'vt-sw-list', role: 'listbox', 'aria-label': 'Recent tabs' });
    this.caption = h('div', { class: 'vt-sw-caption', 'aria-hidden': 'true' });
    // The focus stays in the page, so a screen reader is told of each tab in words.
    this.said = h('div', { class: 'vt-visually-hidden', role: 'status' });
    this.#el = h('div', { class: 'vt-switcher', hidden: true },
      h('div', { class: 'vt-sw-panel vt-glass' }, this.list, this.caption, this.said));
    // Clicking a card switches to it, for a pointer user who opened the overlay by keyboard.
    this.#el.addEventListener('mousedown', e => e.preventDefault());
    this.#el.addEventListener('click', e => {
      const card = e.target.closest?.('.vt-sw-card');
      if (!card || !this.#cycle) return;
      const id = card.dataset.id;
      this.#end();
      this.#model.host.activate(id);
    });
    this.#root.append(this.#el);
  }

  #show() {
    this.#timer = null;
    if (!this.#cycle) return;
    if (!this.#el) this.#build();
    this.#shown = true;
    this.#el.hidden = false;
    this.#render();
    this.#motion.animate(this.#el.firstChild, [
      { opacity: 0, transform: 'scale(0.94)' },
      { opacity: 1, transform: 'none' },
    ], { spring: 'snappy' });
  }

  #sync() {
    const ids = this.#ids();
    if (ids.length < 2) { this.cancel(); return; }
    this.#cycle.update(ids);
    if (this.#shown) this.#render();
  }

  // Keyed update of the visible cards.
  #render() {
    const { start, ids } = this.#cycle.window(cardsThatFit(this.#win.innerWidth));
    const total = this.#cycle.ids.length;
    const seen = new Set();
    ids.forEach((id, i) => {
      const tab = this.#model.get(id);
      if (!tab) return;
      seen.add(id);
      let card = this.#cards.get(id);
      if (!card) {
        card = h('div', { class: 'vt-sw-card', role: 'option', 'data-id': id },
          h('span', { class: 'vt-sw-tile' }, h('img', { class: 'vt-sw-icon', alt: '', draggable: 'false' })),
          h('span', { class: 'vt-sw-title', dir: 'auto' }));
        this.#cards.set(id, card);
      }
      showSiteIcon(card.querySelector('img'), tab);
      showContainer(card.firstChild, tab);
      const title = tab.title || tab.url || 'New tab';
      card.lastChild.textContent = title;
      card.title = title;
      const on = id === this.#cycle.current;
      card.classList.toggle('vt-highlight', on);
      card.classList.toggle('vt-discarded', !!tab.discarded);
      card.setAttribute('aria-selected', on ? 'true' : 'false');
      if (this.list.children[i] !== card) this.list.insertBefore(card, this.list.children[i] ?? null);
    });
    for (const [id, card] of this.#cards) {
      if (!seen.has(id)) { card.remove(); this.#cards.delete(id); }
    }
    this.#el.dataset.moreBefore = start > 0 ? 'true' : 'false';
    this.#el.dataset.moreAfter = start + ids.length < total ? 'true' : 'false';
    const cur = this.#model.get(this.#cycle.current);
    this.caption.textContent = cur ? shortAddress(cur.url) : '';
    this.said.textContent = [cur?.title, this.caption.textContent].filter(Boolean).join(', ');
  }

  dispose() {
    this.#end();
    for (const u of this.#unsubs) u();
    this.#el?.remove();
  }
}
