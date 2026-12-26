// The row that is held while it is dragged (issue #303): a copy of it that is over everything, so
// it is whole wherever it is taken. The row itself keeps its place in the list, unseen.

import { h } from './dom.mjs';

export class HeldRow {
  #row; #el; #from; #dx = 0; #dy = 0;

  // area: the element the copy goes into. lifted: whether it is lifted off the others. count: how
  // many it stands for, which it says when there are several.
  constructor(row, { area, lifted, count = 1 }) {
    this.#row = row;
    this.#from = row.getBoundingClientRect();
    const around = area.getBoundingClientRect(), copy = row.cloneNode(true);
    delete copy.dataset.id;
    copy.removeAttribute('tabindex');
    if (count > 1) copy.dataset.along = count;
    copy.classList.toggle('vt-lifted', lifted);
    // With the classes of its section, whose rows have a look of their own.
    this.#el = h('div', { class: `${row.parentElement.className} vt-held`, 'aria-hidden': 'true', style: {
      left: `${this.#from.left - around.left}px`, top: `${this.#from.top - around.top}px`, width: `${this.#from.width}px` } }, copy);
    area.append(this.#el);
    row.classList.remove('vt-landing');
    row.classList.add('vt-dragging');
  }

  move(dx, dy) {
    this.#dx = dx; this.#dy = dy;
    this.#el.style.translate = `${dx}px ${dy}px`;
  }

  // Puts the row itself where the copy is, for who takes it from there to its place.
  settle() {
    const at = this.#row.getBoundingClientRect();
    this.#row.style.transform = `translate(${this.#from.left + this.#dx - at.left}px, ${this.#from.top + this.#dy - at.top}px)`;
  }

  letGo() {
    this.#el.remove();
    this.#row.style.transform = '';
    this.#row.classList.remove('vt-dragging');
  }
}
