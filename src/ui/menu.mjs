// A small glass context menu. One instance is reused per document.

import { h } from './dom.mjs';

export class Menu {
  #el; #onClose = null;

  constructor(root) {
    this.#el = h('div', { class: 'vt-menu vt-glass', role: 'menu', hidden: true });
    root.append(this.#el);
    this.#el.addEventListener('keydown', e => this.#onKey(e));
    this.#el.addEventListener('click', e => {
      const item = e.target.closest('.vt-menu-item');
      if (!item || item.disabled) return;
      const fn = item._run;
      this.close();
      fn?.();
    });
    this.onOutside = e => { if (!this.#el.contains(e.target)) this.close(); };
  }

  // items: [{ label, run, disabled }] or 'separator'
  open(items, x, y) {
    const root = this.#el.parentElement;
    const box = root.getBoundingClientRect();
    this.#el.replaceChildren(...items.map(it => it === 'separator'
      ? h('div', { class: 'vt-menu-sep', role: 'separator' })
      : Object.assign(h('button', { class: 'vt-menu-item', role: 'menuitem', tabindex: '-1', disabled: it.disabled || null, text: it.label }), { _run: it.run })));
    this.#el.hidden = false;
    const w = this.#el.offsetWidth, hgt = this.#el.offsetHeight;
    const left = Math.min(x - box.left, box.width - w - 8);
    const top = Math.min(y - box.top, box.height - hgt - 8);
    this.#el.style.transform = `translate(${Math.max(8, left)}px, ${Math.max(8, top)}px)`;
    this.#el.querySelector('.vt-menu-item:not([disabled])')?.focus();
    const doc = root.ownerDocument;
    setTimeout(() => doc.addEventListener('pointerdown', this.onOutside, true), 0);
  }

  close() {
    if (this.#el.hidden) return;
    this.#el.hidden = true;
    this.#el.ownerDocument.removeEventListener('pointerdown', this.onOutside, true);
    this.#onClose?.();
  }

  #onKey(e) {
    const items = [...this.#el.querySelectorAll('.vt-menu-item:not([disabled])')];
    const i = items.indexOf(e.target);
    if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus();
    else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length]?.focus();
    else if (e.key === 'Escape' || e.key === 'Tab') this.close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  dispose() { this.close(); this.#el.remove(); }
}
