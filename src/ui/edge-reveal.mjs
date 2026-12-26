// Brings a bar in from the top edge of the window when the pointer asks for it there, in the way
// the sidebar is asked for at its edge (edge-reach.mjs), and takes it out again a moment after the
// pointer has left it. With the keyboard inside, or while it is held, it stays.

import { EdgeReach } from '../core/edge-reach.mjs';
import { pointerIn } from './dom.mjs';

const LEAVE_MS = 420;
const NEAR_PX = 6;        // this far under the bar is still on it
const AWAY = 'translateY(-150%)';

export class EdgeReveal {
  #el; #motion; #win; #held;
  #reach = new EdgeReach(() => this.#show());
  #shown = false;
  #leave = null;          // the timer from when the pointer left
  #onMove = e => this.#move(e);
  #onAway = () => { this.#reach.reset(); this.#leaveSoon(); };
  #onFocusOut = () => this.#leaveSoon();

  // held(): whether something of the bar's is open, such as a menu.
  constructor({ el, motion, held = () => false }) {
    this.#held = held;
    this.#el = el;
    this.#motion = motion;
    this.#win = el.ownerDocument.defaultView;
    el.hidden = true;
    this.#listen('addEventListener');
  }

  #move(e) {
    const { x, y } = pointerIn(this.#win, e);
    if (!this.#shown) { this.#reach.move({ distance: y, y: x, held: e.buttons !== 0 }); return; }
    if (y > this.#el.getBoundingClientRect().bottom + NEAR_PX) this.#leaveSoon();
    else this.#stay();
  }

  #show() {
    this.#shown = true;
    this.#stay();
    this.#el.hidden = false;
    this.#motion.play(this.#el, [{ transform: AWAY }, { transform: 'none' }], { spring: 'glide' });
  }

  #stay() { clearTimeout(this.#leave); this.#leave = null; }

  #leaveSoon() { if (this.#shown) this.#leave ??= setTimeout(() => this.#hide(), LEAVE_MS); }

  async #hide() {
    this.#leave = null;
    if (this.#held() || this.#el.querySelector(':focus-visible')) return;
    this.#shown = false;
    this.#reach.reset();
    try { await this.#motion.play(this.#el, [{ transform: 'none' }, { transform: AWAY }], { spring: 'snappy' })?.finished; } catch { return; }
    if (!this.#shown) this.#el.hidden = true;
  }

  #listen(method) {
    this.#win[method]('pointermove', this.#onMove, { passive: true });
    this.#win.document.documentElement[method]('mouseleave', this.#onAway);
    this.#el[method]('focusout', this.#onFocusOut);
  }

  // The bar shows again, as it does without this.
  dispose() {
    this.#stay();
    this.#reach.reset();
    this.#listen('removeEventListener');
    for (const run of this.#el.getAnimations?.() ?? []) run.cancel();
    this.#el.hidden = false;
  }
}
