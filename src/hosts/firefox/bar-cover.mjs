// Firefox's address bar is in its top layer, in front of all that Vitre shows. Where one of
// Vitre's windows lies over it, that part is cut out of the bar, which then looks and works as
// if it were behind the window. With the focus in it, it is in front again (firefox.css).

export class BarCover {
  #bar; #box = null; #sized;

  constructor({ win, bar }) {
    this.#bar = bar;
    this.#sized = new win.ResizeObserver(() => this.#cut());
  }

  // box: { x, y, w, h } of the window in the browser's, or null when it went.
  cover(box) {
    if (box && !this.#box) this.#sized.observe(this.#bar);
    if (!box) this.#sized.disconnect();
    this.#box = box;
    this.#cut();
  }

  #cut() {
    const { style } = this.#bar, box = this.#box, rect = this.#bar.getBoundingClientRect();
    const over = box && box.x < rect.right && box.x + box.w > rect.left && box.y < rect.bottom && box.y + box.h > rect.top;
    if (over) style.setProperty('--vt-bar-cut', `path(evenodd, "M-200 -200H9999V9999H-200Z M${box.x - rect.left} ${box.y - rect.top}h${box.w}v${box.h}h${-box.w}Z")`);
    else style.removeProperty('--vt-bar-cut');
  }

  dispose() { this.#sized.disconnect(); }
}
