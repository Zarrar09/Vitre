// What the window is moved by while a page runs to its top (issue #296). A few pixels at the edge
// always do. When the pointer comes to rest there, or is pushed against the edge, a strip as high as
// the address bar comes in under it, and a moment after the pointer has left it is gone again, so
// that the page has its top back. This module only decides when: the host's styles make the box
// (.vt-handle) one that moves the window, and one that fills the screen on a double click.
//
//   data-vt-handle="in"   set on the target while the strip is in

import { EdgeReach } from '../core/edge-reach.mjs';
import { h, pointerIn } from './dom.mjs';

const LEAVE_MS = 420;
const HEIGHT = 52;

export class WindowHandle {
  #win; #target;
  #el = h('div', { class: 'vt-handle', 'aria-hidden': 'true' });
  #reach = new EdgeReach(() => { this.#target.dataset.vtHandle = 'in'; });
  #timer = null;           // from when the pointer left the strip
  #onMove = e => this.#move(pointerIn(this.#win, e), e.buttons !== 0);
  #onAway = () => { this.#reach.reset(); this.#leaveSoon(); };

  // root: Vitre's layer. target: what is told.
  constructor({ root, target }) {
    this.#win = root.ownerDocument.defaultView;
    this.#target = target;
    root.append(this.#el);
    this.#listen('addEventListener');
  }

  get shown() { return this.#target.dataset.vtHandle === 'in'; }

  #move({ x, y }, held) {
    if (!this.shown) this.#reach.move({ distance: y, y: x, held });
    else if (y > HEIGHT) this.#leaveSoon();
    else this.#stay();
  }

  #stay() { clearTimeout(this.#timer); this.#timer = null; }

  #leaveSoon() {
    if (this.shown) this.#timer ??= setTimeout(() => { this.#stay(); delete this.#target.dataset.vtHandle; }, LEAVE_MS);
  }

  #listen(method) {
    this.#win[method]('pointermove', this.#onMove, { passive: true });
    this.#win.document.documentElement[method]('mouseleave', this.#onAway);
  }

  dispose() {
    this.#stay();
    this.#reach.reset();
    this.#listen('removeEventListener');
    delete this.#target.dataset.vtHandle;
    this.#el.remove();
  }
}
