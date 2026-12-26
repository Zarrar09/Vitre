// One look of the window goes over into the next (issue #309): a still picture of the window lies over
// it while everything under it changes, and fades out. Nobody waits for it: when the picture is not
// there in time, the change is made without.

import { h } from './dom.mjs';

const IN_TIME_MS = 300;

export class LookFade {
  #root; #motion; #still; #el = null; #gone = false;
  #waits = false;

  // still(): a Promise of an ImageBitmap of the whole window, or null where there can be none.
  constructor({ root, motion, still }) {
    this.#root = root;
    this.#motion = motion;
    this.#still = still;
  }

  // Whether a change is asked for and yet to be made.
  get waits() { return this.#waits; }

  // apply(): makes the change. ready(): resolves when what it needs is loaded. Settings that change
  // in one go are one change, as both are only called after them.
  async into(apply, ready) {
    if (this.#waits) return;
    if (!this.#still || this.#motion.effective === 'off') { apply(); return; }
    this.#waits = true;
    await null;
    const still = await this.#inTime(Promise.all([this.#still(), ready()]).then(([picture]) => picture));
    this.#waits = false;
    if (this.#gone) return;
    const was = still && this.#cover(still);
    apply();
    if (!was) return;
    await this.#motion.animate(was, [{ opacity: 1 }, { opacity: 0 }], { spring: 'gentle', fill: 'both' });
    this.#uncover(was);
  }

  #inTime(promise) {
    const win = this.#root.ownerDocument.defaultView;
    return Promise.race([promise.catch(() => null), new Promise(done => win.setTimeout(done, IN_TIME_MS, null))]);
  }

  // Over everything, the browser's own address bar too, so it is a popover.
  #cover(still) {
    const el = h('canvas', { class: 'vt-look-was', popover: 'manual', 'aria-hidden': 'true' });
    el.width = still.width;
    el.height = still.height;
    el.getContext('bitmaprenderer').transferFromImageBitmap(still);
    this.#root.append(el);
    el.showPopover();
    this.#el?.remove();          // it is in the new picture
    return (this.#el = el);
  }

  #uncover(el) {
    el.remove();
    if (this.#el === el) this.#el = null;
  }

  dispose() { this.#gone = true; this.#el?.remove(); }
}
