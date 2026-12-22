// Firefox's address bar is in its top layer, in front of all that Vitre shows. Where one of
// Vitre's windows lies over it, that part is cut out of the bar, which then looks and works as
// if it were behind the window. With the focus in it, it is in front again (firefox.css).

import { meet, oddly } from '../../core/window-box.mjs';

const hole = ({ x, y, w, h }) => `M${x} ${y}h${w}v${h}h${-w}Z`;

export class BarCover {
  #bar; #sized;
  #boxes = new Map();

  constructor({ win, bar }) {
    this.#bar = bar;
    this.#sized = new win.ResizeObserver(() => this.#cut());
  }

  // id: the window's name. box: { x, y, w, h } of it in the browser's, or null when it went.
  cover(id, box) {
    if (box && !this.#boxes.size) this.#sized.observe(this.#bar);
    if (box) this.#boxes.set(id, box); else this.#boxes.delete(id);
    if (!this.#boxes.size) this.#sized.disconnect();
    this.#cut();
  }

  #cut() {
    const { style } = this.#bar, { left, top, width: w, height: h } = this.#bar.getBoundingClientRect();
    const over = [...this.#boxes.values()].map(box => ({ ...box, x: box.x - left, y: box.y - top })).filter(box => meet(box, { x: 0, y: 0, w, h }));
    if (over.length) style.setProperty('--vt-bar-cut', `path(evenodd, "M-200 -200H9999V9999H-200Z ${oddly(over).map(hole).join(' ')}")`);
    else style.removeProperty('--vt-bar-cut');
  }

  dispose() { this.#sized.disconnect(); }
}
