// Firefox's address bar is in its top layer, in front of all that Vitre shows. Where a part of
// Vitre's lies over it, that part is cut out of the bar, which then looks and works as if it were
// behind (issue #213). It watches for them, so that none has to say where it is.

import { oncePerFrame } from '../../core/frame.mjs';
import { meet, oddly } from '../../core/window-box.mjs';

// These come and go over whatever is there.
const PASSING = '.vt-sidebar, .vt-menu, .vt-popover, .vt-switcher > .vt-sw-panel, .vt-island-card, .vt-undo, .vt-notice';
// These stay open while the bar is used: with the focus in it, it is in front of them again.
const STAYING = '.vt-window';

const hole = ({ x, y, w, h }) => `M${x} ${y}h${w}v${h}h${-w}Z`;
const boxOf = el => { const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect(); return { x, y, w, h }; };
// Where it is once it has come to rest: the same without what moves it there. One that grows has the
// size it grows to in its style (spring-box.mjs).
const restOf = ({ style, offsetLeft: x, offsetTop: y, offsetWidth, offsetHeight }) => ({ x, y, w: parseFloat(style.width) || offsetWidth, h: parseFloat(style.height) || offsetHeight });
const moves = el => el.getAnimations().some(a => a.playState === 'running');

export class BarCover {
  #root; #bar; #changes; #sized; #later;

  constructor({ win, root, bar }) {
    this.#root = root;
    this.#bar = bar;
    this.#later = oncePerFrame(win, () => this.#cut());
    this.#sized = new win.ResizeObserver(this.#later);
    this.#sized.observe(bar);
    this.#changes = new win.MutationObserver(records => {
      for (const { addedNodes } of records) for (const el of addedNodes) this.#watch(el);
      this.#later();
    });
    this.#changes.observe(root, { childList: true });
    this.#changes.observe(bar, { attributes: true, attributeFilter: ['focused'] });
    for (const el of root.children) this.#watch(el);
    bar.addEventListener('transitionrun', this.#later);
  }

  #watch(el) {
    if (el.matches?.(`${PASSING}, ${STAYING}, .vt-switcher`)) this.#changes.observe(el, { attributes: true, attributeFilter: ['hidden', 'style'] });
  }

  #cut() {
    const bar = boxOf(this.#bar);
    const parts = this.#root.querySelectorAll(this.#bar.hasAttribute('focused') ? PASSING : `${PASSING}, ${STAYING}`);
    const shown = [...parts].filter(el => el.checkVisibility({ visibilityProperty: true }));
    const over = shown.map(boxOf).filter(box => meet(box, bar)).map(box => ({ ...box, x: box.x - bar.x, y: box.y - bar.y }));
    if (over.length) this.#bar.style.setProperty('--vt-bar-cut', `path(evenodd, "M-200 -200H9999V9999H-200Z ${oddly(over).map(hole).join(' ')}")`);
    else this.#bar.style.removeProperty('--vt-bar-cut');
    // On from frame to frame only while something is on its way over the bar, or the bar under it.
    if (shown.some(el => moves(el) && meet(restOf(el), bar)) || (over.length && moves(this.#bar))) this.#later();
  }

  dispose() {
    this.#later.cancel();
    this.#changes.disconnect();
    this.#sized.disconnect();
    this.#bar.removeEventListener('transitionrun', this.#later);
    this.#bar.style.removeProperty('--vt-bar-cut');
  }
}
