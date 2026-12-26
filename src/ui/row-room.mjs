// The rows of a list or a grid step aside for one that is dragged among them (issue #303), and the
// gap has a mark. Without motion they stay, and the caller shows the place in another way.

import { h, restingBox } from './dom.mjs';
import { roomFor } from '../core/row-room.mjs';

export class RowRoom {
  #area; #motion; #slot; #moved = [];

  // area: the element the mark goes into, which holds every section.
  constructor({ area, motion }) {
    this.#area = area;
    this.#motion = motion;
    this.#slot = h('div', { class: 'vt-drop-slot', hidden: true, 'aria-hidden': 'true' });
    area.append(this.#slot);
  }

  // Makes room for the held row where target says: { container, index among the others }. Returns
  // whether it did, which it can only among the rows the held one is from.
  show(held, target) {
    const section = held.parentElement;
    if (this.#motion.effective !== 'full' || target?.container !== section) { this.close({ gently: true }); return false; }
    const rows = [...section.children].filter(row => row.dataset.id);
    const boxes = rows.map(restingBox), at = rows.indexOf(held);
    const ways = roomFor(boxes.map(({ left, top }) => ({ x: left, y: top })), at, target.index);
    section.classList.add('vt-parting');
    rows.forEach((row, i) => { if (i !== at) row.style.translate = ways[i].x || ways[i].y ? `${ways[i].x}px ${ways[i].y}px` : ''; });
    this.#moved = rows;
    this.#mark(boxes[at], ways[at]);
    return true;
  }

  #mark(box, way) {
    const area = this.#area.getBoundingClientRect(), slot = this.#slot, came = slot.hidden;
    slot.hidden = false;
    Object.assign(slot.style, { width: `${box.width}px`, height: `${box.height}px`, translate: `${box.left - area.left + way.x}px ${box.top - area.top + way.y}px` });
    if (came) this.#motion.animate(slot, [{ opacity: 0, scale: '0.9' }, { opacity: 1, scale: '1' }], { spring: 'snappy' });
  }

  // gently: the rows slide back, as the held one went elsewhere. Otherwise they are back at once,
  // for whoever moves them from here.
  close({ gently = false } = {}) {
    this.#slot.hidden = true;
    for (const row of this.#moved) row.style.translate = '';
    if (!gently) for (const section of new Set(this.#moved.map(row => row.parentElement))) section?.classList.remove('vt-parting');
    if (!gently) this.#moved = [];
  }
}
