// Choosing a picture, for the profile button (issue #119) or a site (issue #59): one field that
// finds an emoji, takes any emoji pasted in or your initials, a grid to pick from, and a file.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { Popover } from './popover.mjs';
import { petPicture } from './pet-tiles.mjs';
import { PET_NAMES } from '../core/pet.mjs';
import { findPictures, pictureKind } from '../core/profile-picture.mjs';

const COLUMNS = 7;   // of the grid (picture-picker.css)

// What stands for a picture, drawn the same on the profile button and in settings. A photo
// that is no longer there is the plain icon again. pet: which one it is without a picture, for a
// profile (issue #285).
export function pictureEl(value, files = null, pet = null) {
  const kind = pictureKind(value);
  const src = kind === 'photo' ? files?.pictureUrl?.(value) : null;
  if (src) return h('img', { class: 'vt-picture', src, alt: '', draggable: 'false', onerror: e => e.target.replaceWith(icon('profile')) });
  if (kind === 'emoji' || kind === 'initials') return h('span', { class: 'vt-picture', 'data-kind': kind, 'aria-hidden': 'true', text: value });
  return Object.hasOwn(PET_NAMES, pet ?? '') ? petPicture(pet) : icon('profile');
}

export class PicturePicker {
  #popover;
  #subject = null;   // what the picture is for (picture-subjects.mjs)

  constructor({ motion, root }) {
    this.titleEl = h('p', { class: 'vt-pic-title', dir: 'auto' });
    this.searchEl = h('input', { class: 'vt-pic-search', type: 'text', placeholder: 'Find an emoji, or type initials', 'aria-label': 'Find an emoji, or type initials', spellcheck: 'false', autocomplete: 'off', oninput: () => this.#render() });
    this.gridEl = h('div', { class: 'vt-pic-grid', role: 'group', 'aria-label': 'Pictures' });
    this.noteEl = h('p', { class: 'vt-pic-note', role: 'status', hidden: true });
    this.fileBtn = h('button', { class: 'vt-pic-action', type: 'button', onclick: () => this.#chooseFile() });
    this.clearBtn = h('button', { class: 'vt-pic-action', type: 'button', onclick: () => this.#choose('') });
    this.el = h('div', { class: 'vt-pic' },
      this.titleEl, this.searchEl, this.gridEl, this.noteEl, h('div', { class: 'vt-pic-actions' }, this.fileBtn, this.clearBtn));
    root.append(this.el);
    this.#popover = new Popover({ el: this.el, motion, onClose: () => { this.searchEl.value = ''; } });
    this.gridEl.addEventListener('click', e => { const item = e.target.closest('.vt-pic-item'); if (item) this.#choose(item.dataset.value); });
    this.el.addEventListener('keydown', e => this.#onKey(e));
  }

  get isOpen() { return this.#popover.isOpen; }

  // anchor: what it was asked for from. subject: what the picture is for.
  toggle(anchor, subject) {
    if (this.isOpen) { this.#popover.close(); return; }
    const { title, none, file } = this.#subject = subject;
    this.el.setAttribute('aria-label', title);
    this.titleEl.textContent = title;
    this.fileBtn.hidden = !file;
    this.fileBtn.replaceChildren(icon('image'), file?.label ?? '');
    this.clearBtn.hidden = !subject.value;
    this.clearBtn.replaceChildren(icon(none.icon), none.label);
    this.#note('');
    this.#render();
    this.#popover.open(anchor);
    this.searchEl.focus();
  }

  #render() {
    const current = this.#subject.value;
    const found = findPictures(this.searchEl.value);
    this.gridEl.replaceChildren(...found.map(({ value, name }, i) => h('button', {
      class: 'vt-pic-item', type: 'button', title: name, 'aria-label': name, 'aria-pressed': String(value === current), 'data-value': value, tabindex: i ? '-1' : '0',
    }, pictureEl(value))));
    this.gridEl.toggleAttribute('data-found', !!this.searchEl.value.trim());   // Enter takes the first
    this.gridEl.scrollTop = 0;
    this.#note(found.length ? '' : 'No emoji by that name. Paste any emoji here, or type one or two letters.');
  }

  #choose(value) {
    this.#subject.set(value);
    this.#popover.close();
  }

  async #chooseFile() {
    try {
      const value = await this.#subject.file.pick();
      if (value) this.#choose(value);
    } catch (e) {
      this.#note(e?.reason ?? 'Could not use that file');
    }
  }

  #note(text) {
    this.noteEl.textContent = text;
    this.noteEl.hidden = !text;
  }

  // Focus stays in the field while typing. Down goes into the grid, where the arrows move and
  // any letter goes back to the field.
  #onKey(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const items = [...this.gridEl.children], index = items.indexOf(e.target);
    let to = null;
    if (e.target === this.searchEl) {
      if (e.key === 'ArrowDown') to = items[0];
      else if (e.key === 'Enter' && this.searchEl.value.trim()) { if (items[0]) this.#choose(items[0].dataset.value); }
      else return;
    } else if (index === -1) return;
    else if (e.key === 'ArrowUp' && index < COLUMNS) to = this.searchEl;
    else if (e.key === 'Home') to = items[0];
    else if (e.key === 'End') to = items.at(-1);
    else if (e.key.length === 1 && e.key !== ' ') { this.searchEl.focus(); return; }   // and the letter goes in it
    else {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[e.key];
      if (!step) return;
      to = items[index + step];
    }
    e.preventDefault();
    to?.focus();
  }

  dispose() { this.#popover.dispose(); }
}
