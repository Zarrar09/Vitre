// The spaces' row at the foot of the sidebar (issue #164): the current space by its name, a dot
// for each of the others and a plus. It is out of sight until the pointer or the keyboard comes
// near, or the space changes. A two finger swipe over the sidebar switches too, and the tabs
// follow the fingers.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { MAX_SPACES, spaceBeside } from '../core/spaces.mjs';
import { Swipe, QUIET_MS } from '../core/swipe.mjs';

const STAY_MS = 1400;      // how long it shows after a change
const FOLLOW = 0.6;        // of the fingers' way, that the tabs go
const AT_AN_END = 0.2;     // the same with no space on that side

export class SpaceSwitcher {
  #spaces; #motion; #menu; #area; #list;
  #swipe = new Swipe();
  #shown; #stay = null; #quiet = null; #offs = [];

  // spaces: the host's SpaceHost. area: takes the swipe. list: the part that moves with it.
  // menu(items, x, y, options): opens a context menu.
  constructor({ spaces, motion, area, list, menu }) {
    this.#spaces = spaces;
    this.#motion = motion;
    this.#menu = menu;
    this.#area = area;
    this.#list = list;
    this.#shown = spaces.current;
    this.el = h('div', { class: 'vt-spaces', role: 'tablist', 'aria-label': 'Spaces' });
    this.#on(this.el, 'click', e => this.#onClick(e));
    this.#on(this.el, 'dblclick', e => { const space = this.#spaceAt(e); if (space) this.rename(space.id); });
    this.#on(this.el, 'contextmenu', e => this.#onContextMenu(e));
    this.#on(area, 'wheel', e => this.#onWheel(e), { passive: false });
    this.#offs.push(spaces.on('change', () => this.#onChange()));
    this.#render();
  }

  // Shows the row for a moment.
  flash() {
    this.el.dataset.shown = '';
    clearTimeout(this.#stay);
    this.#stay = setTimeout(() => delete this.el.dataset.shown, STAY_MS);
  }

  // The name turns into a field, in place.
  rename(id) {
    const space = this.#spaces.list.find(s => s.id === id);
    const button = this.el.querySelector(`[data-space="${id}"]`);
    if (!space || !button) return;
    const field = h('input', { class: 'vt-space-name', dir: 'auto', type: 'text', value: space.name, maxlength: '40', 'aria-label': 'Name of the space', spellcheck: 'false' });
    const done = keep => {
      if (!field.isConnected) return;
      const name = field.value;
      this.#render();
      if (keep) this.#spaces.rename(id, name);
    };
    field.addEventListener('blur', () => done(true));
    field.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); done(e.key === 'Enter'); }
    });
    button.replaceWith(field);
    field.focus();
    field.select();
  }

  #render() {
    const { list, current } = this.#spaces;
    this.el.replaceChildren(
      ...list.map(s => h('button', { type: 'button', class: 'vt-space', role: 'tab', 'data-space': s.id, title: s.name, 'aria-label': s.name, 'aria-selected': String(s.id === current) },
        s.id === current ? h('span', { dir: 'auto', text: s.name }) : null)),
      ...(list.length < MAX_SPACES ? [h('button', { type: 'button', class: 'vt-space-add', title: 'New space', 'aria-label': 'New space' }, icon('plus'))] : []));
  }

  #onChange() {
    const { list, current } = this.#spaces;
    const place = id => list.findIndex(s => s.id === id);
    const from = this.#shown;
    this.#shown = current;
    this.#render();
    if (from === current) return;
    this.flash();
    // The tabs come in from the side the space is on.
    const side = place(current) > place(from) ? 1 : -1;
    this.#list.style.translate = '';
    this.#motion.animate(this.#list, [{ opacity: 0, translate: `${side * 56}px 0` }, { opacity: 1, translate: '0 0' }], { spring: 'snappy' });
  }

  #spaceAt(e) {
    const id = e.target.closest?.('[data-space]')?.dataset.space;
    return this.#spaces.list.find(s => s.id === id) ?? null;
  }

  #onClick(e) {
    if (e.target.closest('.vt-space-add')) this.#spaces.add();
    else if (this.#spaceAt(e)) this.#spaces.switchTo(this.#spaceAt(e).id);
  }

  #onContextMenu(e) {
    const space = this.#spaceAt(e);
    if (!space) return;
    e.preventDefault();
    e.stopPropagation();
    this.flash();
    this.#menu([
      { label: 'Rename', run: () => this.rename(space.id) },
      { label: 'Remove, and keep its tabs', disabled: this.#spaces.list.length < 2, run: () => this.#spaces.remove(space.id) },
    ], e.clientX, e.clientY, { label: `Actions for ${space.name}`, above: true });
  }

  #onWheel(e) {
    if (e.ctrlKey || this.#spaces.list.length < 2) return;
    const { offset, step } = this.#swipe.move(e, e.timeStamp);
    if (!this.#swipe.sideways) return;
    e.preventDefault();
    clearTimeout(this.#quiet);
    this.#quiet = setTimeout(() => this.#letGo(), QUIET_MS);
    const to = spaceBeside(this.#spaces, Math.sign(offset));
    if (step && to) { this.#spaces.switchTo(to); return; }
    if (!offset) return;
    this.flash();
    this.#list.style.translate = `${-offset * (to ? FOLLOW : AT_AN_END)}px 0`;
  }

  // The fingers left before it was a swipe: the tabs go back.
  #letGo() {
    this.#swipe.reset();
    const from = this.#list.style.translate;
    if (!from) return;
    this.#list.style.translate = '';
    this.#motion.animate(this.#list, [{ translate: from }, { translate: '0 0' }], { spring: 'snappy' });
  }

  #on(el, type, fn, options) {
    el.addEventListener(type, fn, options);
    this.#offs.push(() => el.removeEventListener(type, fn, options));
  }

  dispose() {
    clearTimeout(this.#stay);
    clearTimeout(this.#quiet);
    for (const off of this.#offs) off();
  }
}
