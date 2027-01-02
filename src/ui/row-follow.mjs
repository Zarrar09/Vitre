// A list that scrolls follows one of its rows, such as the active tab's (issue #323): it comes into
// view when it becomes that one, and stays there while rows come and go around it. Whoever scrolls
// the list by hand has it to themselves until the next one.

import { placeIn } from './dom.mjs';
import { oncePerFrame } from '../core/frame.mjs';
import { scrollToShow } from '../core/edge-scroll.mjs';

const CLEAR = 24;   // of the soft edge (soft-edges.css)
const BY_HAND = ['wheel', 'touchmove'];

// Scrolls the list no further than it takes. gently: it glides there.
export function bringIntoView(list, row, { gently = false } = {}) {
  const top = scrollToShow({ top: placeIn(list, row), height: row.offsetHeight }, list, CLEAR);
  if (top !== null) list.scrollTo({ top, behavior: gently ? 'smooth' : 'instant' });
}

export class RowFollow {
  #lists; #row; #motion; #size; #show;
  #last = null;
  #byHand = false;         // scrolled since then
  #atOnce = false;

  // lists: what scrolls; the row is in one of them. row(): the one to follow now, or null.
  constructor({ lists, row, motion }) {
    this.#lists = lists;
    this.#row = row;
    this.#motion = motion;
    const win = lists[0].ownerDocument.defaultView;
    this.#show = oncePerFrame(win, () => this.#bring());
    // All is laid out at this moment, so what measures does it now and not in the next frame, by when a
    // window that someone resizes has another size again (issue #453).
    this.#size = new win.ResizeObserver(() => { this.look({ moved: true }); this.#show.now(); });
    for (const list of lists) {
      this.#size.observe(list);
      for (const type of BY_HAND) list.addEventListener(type, this.leave, { passive: true });
    }
  }

  // Call when the row may be another one. moved: also when it is not, as rows came or went.
  // atOnce: the list is new to whoever looks, so it does not glide.
  look({ moved = false, atOnce = false } = {}) {
    const row = this.#row();
    if (row !== this.#last) this.#byHand = false; else if (!moved) return;
    this.#last = row;
    if (this.#byHand || !row) return;
    this.#atOnce ||= atOnce;
    this.#show();
  }

  // Someone looks at another part of the list.
  leave = () => { this.#byHand = true; this.#show.cancel(); };

  #bring() {
    const row = this.#row(), list = this.#lists.find(l => l.contains(row));
    // Nothing glides in a list that is hidden: Firefox puts that off, and then forgets it.
    const gently = !this.#atOnce && this.#motion.effective === 'full' && list?.checkVisibility({ visibilityProperty: true });
    if (list) bringIntoView(list, row, { gently });
    this.#atOnce = false;
  }

  dispose() {
    this.#show.cancel();
    this.#size.disconnect();
    for (const list of this.#lists) for (const type of BY_HAND) list.removeEventListener(type, this.leave);
  }
}
