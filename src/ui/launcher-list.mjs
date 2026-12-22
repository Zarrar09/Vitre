// The launcher as a panel beside the pointer with a field for what is typed and the tabs under
// it. They are in a scroller, so the wheel, a touchpad and the keyboard move them as they do any
// list (issue #129). ListLook has a row for each tab; the cards build on the same panel
// (launcher-cards.mjs).

import { listLayout } from '../core/layout.mjs';
import { flip } from './dom.mjs';

// In CSS pixels, with launcher.css.
const HEADER = 50;
const LIST = { width: 368, row: 50, padding: 8, most: 8 };
const FADE = 24;           // of the edge where there is more
const MOST = 60;           // tabs, so that opening stays instant with hundreds; typing finds the rest

export class PanelLook {
  #scrolled = null;
  #glide = null;

  // parts: the launcher's elements. choose(index): highlights a tab. pointer(): where it is in
  // the window, or null.
  constructor(parts, { motion, choose, pointer }) {
    this.parts = parts;
    this.motion = motion;
    this.choose = choose;
    this.pointer = pointer;
    this.wheeling = false;       // the wheel moves the list, so the highlight follows the pointer
    this.#scrolled = () => this.#onScroll();
  }

  // The box of the panel, by the layout of the look.
  measure() { throw new Error('a look says how big it is'); }

  get most() { return MOST; }
  get layout() { return this.box; }

  // Called before the tabs change, for those that stay to glide to their new places.
  hold() { this.#glide = flip(this.parts.stage, this.motion, '.vt-ln-item'); }

  place(items, { origin, viewport, opening }) {
    const { panel, stage } = this.parts;
    this.origin = origin;
    this.box = this.measure({ count: Math.max(1, items.length), anchor: origin, header: HEADER, viewport, at: opening ? null : this.box });
    if (opening) {
      this.wheeling = false;
      stage.scrollTop = 0;
      stage.addEventListener('scroll', this.#scrolled, { passive: true });
    }
    const { x, y, width, height } = this.box;
    Object.assign(panel.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
    for (const el of items) { el.style.transform = ''; stage.append(el); }
    this.#glide?.();
    this.#glide = null;
    this.#markMore();
  }

  highlight(el) {
    Object.assign(this.parts.spot.style, { transform: `translate(${el.offsetLeft}px, ${el.offsetTop}px)`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px` });
    if (!this.wheeling) this.#reveal(el);
  }

  key(name, i, count) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[name];
    return step ? (i + step + count) % count : null;
  }

  wheel(e) {
    const { stage } = this.parts;
    this.wheeling = true;
    // Over the page around the panel the wheel scrolls it too.
    if (stage.contains(e.target)) return;
    e.preventDefault();
    stage.scrollBy({ top: e.deltaY, behavior: 'smooth' });
  }

  // It grows out of the pointer in one piece.
  enter() {
    const { panel } = this.parts;
    panel.style.transformOrigin = `${this.origin.x - this.box.x}px ${this.origin.y - this.box.y}px`;
    return this.motion.animate(panel, [{ opacity: 0, transform: 'scale(0.86)' }, { opacity: 1, transform: 'none' }], { spring: 'pop' });
  }

  leave() {
    const { panel, stage } = this.parts;
    stage.removeEventListener('scroll', this.#scrolled);
    return this.motion.animate(panel, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.94)' }], { spring: 'snappy', speed: 1.8, fill: 'forwards' })
      .then(() => { panel.style.transformOrigin = ''; });
  }

  // Scrolls just far enough to show a tab clear of the faded edges.
  #reveal(el) {
    const { stage } = this.parts;
    const top = el.offsetTop - FADE, bottom = el.offsetTop + el.offsetHeight + FADE;
    if (top < stage.scrollTop) stage.scrollTop = top;
    else if (bottom > stage.scrollTop + stage.clientHeight) stage.scrollTop = bottom - stage.clientHeight;
  }

  #markMore() {
    const { stage } = this.parts;
    const above = stage.scrollTop > 2, below = stage.scrollTop + stage.clientHeight < stage.scrollHeight - 2;
    if (above || below) stage.dataset.more = above && below ? 'both' : above ? 'above' : 'below';
    else delete stage.dataset.more;
  }

  // The wheel moves the tabs under a still pointer, which sends no pointer event: the one that is
  // now under it takes the highlight.
  #onScroll() {
    this.#markMore();
    this.scrolled?.();
    const { stage } = this.parts, at = this.pointer();
    if (!this.wheeling || !at) return;
    const el = stage.ownerDocument.elementFromPoint(at.x, at.y)?.closest?.('.vt-ln-item');
    if (el && stage.contains(el)) this.choose(Number(el.dataset.index));
  }
}

export class ListLook extends PanelLook {
  measure(where) { return listLayout({ ...LIST, ...where }); }
}
