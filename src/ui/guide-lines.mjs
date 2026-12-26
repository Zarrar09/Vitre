// Lines that show where the notch goes while it is being placed (issue #353): one across at its
// height and one down at its distance from the edge, each with its number, and the middle to aim
// for. The same ones lie over the whole window and in the picture of it on the settings page.

import { h } from './dom.mjs';
import { PLACE } from '../core/notch-place.mjs';

export class GuideLines {
  constructor() {
    this.across = h('span', { class: 'vt-guide-tag' });
    this.down = h('span', { class: 'vt-guide-tag' });
    this.el = h('div', { class: 'vt-guides', 'aria-hidden': 'true' },
      h('span', { class: 'vt-guide vt-guide-middle' }),
      h('span', { class: 'vt-guide vt-guide-across' }, this.across),
      h('span', { class: 'vt-guide vt-guide-down' }, this.down));
  }

  // place: percent down the edge. gap: pixels from it.
  set({ place, gap, right }) {
    this.el.style.setProperty('--vt-guide-at', `${place}%`);
    this.el.style.setProperty('--vt-guide-in', `${gap}px`);
    this.el.toggleAttribute('data-right', right);
    this.el.toggleAttribute('data-middle', place === PLACE.middle);
    this.across.textContent = place === PLACE.middle ? 'Middle' : `${place} %`;
    this.down.textContent = `${gap} px`;
  }

  show(on) { this.el.toggleAttribute('data-on', on); }
}
