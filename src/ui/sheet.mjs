// What the windows that take the whole window do while they are open (settings, search): a dark
// layer over everything and a panel on it. Closing gives the focus and the pointer back at once,
// and what is seen of it fades after that, so a press or a key right after it goes to the page.

const OPENS = 'snappy', LEAVES = { spring: 'snappy', speed: 1.8 };

export class Sheet {
  #el; #panel; #motion; #from; #gone;
  #open = false;
  #returnTo = null;    // what had the focus before
  #leaving = null;     // the animation of it going away

  // el: the layer with the panel in it, hidden. from: where the panel comes from, as a
  // transform. gone(): it is off the screen, optional.
  constructor({ el, panel, motion, from, gone = null }) {
    this.#el = el;
    this.#panel = panel;
    this.#motion = motion;
    this.#from = from;
    this.#gone = gone;
  }

  get isOpen() { return this.#open; }

  // focus: what gets the focus.
  open(focus) {
    this.#leaving?.cancel();
    if (this.#leaving) this.#finish();
    this.#open = true;
    this.#returnTo = this.#el.ownerDocument.activeElement;
    this.#el.classList.remove('vt-closing');
    this.#el.hidden = false;
    this.#motion.animate(this.#el, [{ opacity: 0 }, { opacity: 1 }], LEAVES);
    this.#motion.animate(this.#panel, [{ transform: this.#from }, { transform: 'none' }], { spring: OPENS });
    focus.focus();
  }

  // Resolves once it is off the screen. restore: give the focus back to where it was; not
  // wanted after something was opened from it, which takes the focus.
  async close({ restore = true } = {}) {
    this.#open = false;
    this.#el.classList.add('vt-closing');
    const doc = this.#el.ownerDocument, holdsFocus = () => this.#el.contains(doc.activeElement);
    if (restore && holdsFocus()) this.#returnTo?.focus?.({ preventScroll: true });
    if (holdsFocus()) doc.activeElement.blur();
    this.#returnTo = null;
    const leaving = this.#leaving = this.#motion.play(this.#el, [{ opacity: 1 }, { opacity: 0 }], { ...LEAVES, fill: 'forwards' });
    try { await leaving?.finished; } catch { return; }   // opened again on its way out
    if (this.#leaving === leaving) this.#finish();
  }

  #finish() {
    this.#el.hidden = true;
    this.#leaving?.cancel();
    this.#leaving = null;
    this.#gone?.();
  }
}
