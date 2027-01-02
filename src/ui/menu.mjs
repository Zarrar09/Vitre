// A small glass context menu. One instance is reused per owner.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { brief } from '../core/address.mjs';

const EDGE = 8;              // what it keeps from the window's edges, in pixels

// Lists of items as one, with a line between those that have any. Where there is no item there
// can be null, undefined or false.
export function grouped(...lists) {
  return lists.map(list => (list ?? []).filter(Boolean)).filter(list => list.length)
    .flatMap((list, i) => (i ? ['separator', ...list] : list));
}

function siteImage(site) {
  const img = h('img', { alt: '', draggable: 'false' });
  showSiteIcon(img, site);
  return img;
}

export class Menu {
  #el;
  #returnFocus = null;
  #armTimer = 0;

  constructor(root) {
    this.#el = h('div', { class: 'vt-menu vt-glass', role: 'menu', hidden: true });
    root.append(this.#el);
    this.#el.addEventListener('keydown', e => this.#onKey(e));
    const choose = e => {
      const item = e.target.closest('.vt-menu-item');
      if (!item || item.disabled) return;
      const fn = item._run;
      this.close();
      fn?.(e);
    };
    this.#el.addEventListener('click', choose);
    this.#el.addEventListener('auxclick', e => { if (e.button === 1) choose(e); });
    this.onOutside = e => { if (!this.#el.contains(e.target)) this.close({ restore: false }); };
  }

  get isOpen() { return !this.#el.hidden; }
  get element() { return this.#el; }

  // items: [{ label, run, disabled, keys, checked, colour, site }] or 'separator'. run gets the
  // click. keys: its shortcut, as it is read. checked: for one of several to choose from, whether
  // it is the one. colour: a dot of it before the label. site: { url, title, icon } of the page it
  // stands for, for its icon.
  // x, y: where to open, in client coordinates. returnFocus: element to focus on close.
  // above: open upwards from y, for a button at the foot of a surface. before: end at x, for
  // one at the right of it.
  open(items, x, y, { returnFocus = null, label = 'Tab actions', above = false, before = false } = {}) {
    const root = this.#el.parentElement;
    const box = root.getBoundingClientRect();
    this.#returnFocus = returnFocus;
    this.#el.setAttribute('aria-label', label);
    this.#el.replaceChildren(...items.filter(Boolean).map(it => it === 'separator'
      ? h('div', { class: 'vt-menu-sep', role: 'separator' })
      : Object.assign(h('button', { title: brief(it.site?.url) ?? null, class: 'vt-menu-item', role: it.checked === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': it.checked === undefined ? null : String(it.checked), tabindex: '-1', disabled: it.disabled || null, 'aria-keyshortcuts': it.keys || null },
        it.site ? siteImage(it.site) : null,
        h('span', { class: it.colour ? 'vt-menu-dot' : 'vt-menu-label', dir: it.site ? 'auto' : null, style: { '--vt-container': it.colour ?? '' }, text: it.label }), it.keys ? h('span', { class: 'vt-menu-keys', 'aria-hidden': 'true', text: it.keys }) : null, it.checked ? icon('check') : null), { _run: it.run })));
    const { style } = this.#el;
    style.left = style.top = '0';        // where it has all the room to be measured
    this.#el.hidden = false;
    const w = this.#el.offsetWidth, hgt = this.#el.offsetHeight, at = { x: x - box.left, y: y - box.top };
    const left = Math.max(EDGE, Math.min(at.x - (before ? w : 0), box.width - w - EDGE));
    const top = Math.max(EDGE, above ? at.y - hgt : Math.min(at.y, box.height - hgt - EDGE));
    // Laid out in its place, not moved there, for the glass under it (glass-align.mjs). It opens
    // out of the point it was asked for at.
    style.left = `${left}px`;
    style.top = `${top}px`;
    style.transformOrigin = `${at.x - left}px ${at.y - top}px`;
    this.#items()[0]?.focus();
    // Listen for outside presses from the next task on, so the press that opened the
    // menu does not close it. Cleared if the menu closes first.
    const doc = root.ownerDocument;
    clearTimeout(this.#armTimer);
    this.#armTimer = setTimeout(() => {
      this.#armTimer = 0;
      if (this.isOpen) doc.addEventListener('pointerdown', this.onOutside, true);
    }, 0);
  }

  // restore: give focus back to where it was. Not wanted when the user pressed elsewhere.
  close({ restore = true } = {}) {
    if (this.#el.hidden) return;
    this.#el.hidden = true;
    clearTimeout(this.#armTimer);
    this.#armTimer = 0;
    this.#el.ownerDocument.removeEventListener('pointerdown', this.onOutside, true);
    const target = this.#returnFocus;
    this.#returnFocus = null;
    if (restore && target?.isConnected) target.focus({ preventScroll: true });
  }

  #items() { return [...this.#el.querySelectorAll('.vt-menu-item:not([disabled])')]; }

  #onKey(e) {
    const items = this.#items();
    const index = items.indexOf(e.target);
    switch (e.key) {
      case 'ArrowDown': items[(index + 1) % items.length]?.focus(); break;
      case 'ArrowUp': items[(index - 1 + items.length) % items.length]?.focus(); break;
      case 'Home': items[0]?.focus(); break;
      case 'End': items.at(-1)?.focus(); break;
      case 'Escape': this.close(); break;
      case 'Tab': this.close(); break;
      default: {
        // Type ahead: the first letter of an item moves to it.
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.toLowerCase();
        const order = [...items.slice(index + 1), ...items.slice(0, index + 1)];
        const hit = order.find(b => b.textContent.trim().toLowerCase().startsWith(k));
        if (!hit) return;
        hit.focus();
      }
    }
    e.preventDefault();
    e.stopPropagation();
  }

  dispose() { this.close({ restore: false }); this.#el.remove(); }
}
