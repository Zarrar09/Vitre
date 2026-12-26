// What sites have to say while Vitre is in front (issue #332): it comes out of the notch and folds
// back into it, or out of the sidebar where that stays. It never takes the focus.

import { AlertList } from './alert-list.mjs';
import { restingBox } from './dom.mjs';
import { placeGlass } from './glass-align.mjs';
import { Leaving } from './leaving.mjs';

const EDGE = 16;     // kept free at the top and the bottom of the window
const OUT = [{ opacity: 0, transform: 'scale(0.3)' }, { opacity: 1, transform: 'none' }];

export class NotchAlerts {
  #root; #from; #over; #motion; #list; #leaving; #off; #sizes; #sides;

  // from(): the element it comes out of, as things are now. over(): what lies over all of Vitre, or
  // null. That is the address bar, which is in the middle of a start page.
  constructor({ root, alerts, from, over = () => null, motion }) {
    this.#root = root;
    this.#from = from;
    this.#over = over;
    this.#motion = motion;
    this.#list = new AlertList({ alerts, motion });
    this.el = this.#list.el;
    this.#leaving = new Leaving(this.el, motion);
    root.append(this.el);
    // It keeps beside what it came out of: the notch grows and shrinks, and the sidebar comes over it.
    const { ResizeObserver, MutationObserver } = root.ownerDocument.defaultView;
    this.#sizes = new ResizeObserver(() => this.#place());
    this.#sides = new MutationObserver(() => this.#keep());
    this.#off = alerts.on('change', () => this.#show(alerts.list));
  }

  get isOpen() { return !this.el.hidden && !this.el.classList.contains('vt-closing'); }

  #show(list) {
    if (!list.length) { if (this.isOpen) this.#leave(); return; }
    const was = this.isOpen;
    if (!was) { this.#leaving.stop(); this.#list.clear(); }
    this.#list.update(list);
    this.el.hidden = false;
    if (was) { this.#place(); return; }
    this.#keep();
    this.#sides.observe(this.#root, { attributes: true, attributeFilter: ['data-vt-sidebar', 'data-vt-side'] });
    this.#motion.animate(this.el, OUT, { spring: 'island' });
  }

  #leave() {
    this.#rest();
    this.#leaving.start(() => this.#list.clear());
  }

  #keep() {
    this.#sizes.disconnect();
    this.#sizes.observe(this.#from());
    this.#place();
  }
  #rest() {
    this.#sizes.disconnect();
    this.#sides.disconnect();
  }

  // Its middle beside that of what it comes out of, as far as the window allows.
  #place() {
    const { style } = this.el, from = this.#from(), all = this.#root.getBoundingClientRect();
    // Across, where it will be: the sidebar is still sliding in.
    const { left, right } = restingBox(from), at = from.getBoundingClientRect();
    const height = this.el.offsetHeight, middle = at.top - all.top + at.height / 2;
    const top = this.#clear(Math.max(EDGE, Math.min(middle - height / 2, all.height - height - EDGE)), height, all);
    const beside = this.#root.dataset.vtSide === 'right' ? all.right - left : right - all.left;
    style.top = `${Math.round(top)}px`;
    style.setProperty('--vt-alerts-beside', `${Math.round(beside)}px`);
    style.setProperty('--vt-alerts-from', `${Math.round(middle - top)}px`);
    placeGlass(this.el);
  }

  // That, or the nearest place above or below the address bar when it would be under it.
  #clear(top, height, all) {
    const bar = this.#over()?.getBoundingClientRect(), above = bar && bar.top - all.top - EDGE - height, below = bar && bar.bottom - all.top + EDGE;
    if (!bar?.width || top >= below || top <= above) return top;
    const fits = [above, below].filter(at => at >= EDGE && at + height <= all.height - EDGE);
    return fits.sort((a, b) => Math.abs(a - top) - Math.abs(b - top))[0] ?? top;
  }

  dispose() {
    this.#off();
    this.#rest();
    this.#leaving.stop();
    this.el.remove();
  }
}
