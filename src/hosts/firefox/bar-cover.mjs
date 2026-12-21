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
    const { style } = this.#bar, box = this.#box, r = this.#bar.getBoundingClientRect();
    const over = box && box.x < r.right && box.x + box.w > r.left && box.y < r.bottom && box.y + box.h > r.top;
    if (over) style.setProperty('--vt-bar-cut', `path(evenodd, "M-200 -200H9999V9999H-200Z M${box.x - r.left} ${box.y - r.top}h${box.w}v${box.h}h${-box.w}Z")`);
    else style.removeProperty('--vt-bar-cut');
  }

  dispose() { this.#sized.disconnect(); }
}
