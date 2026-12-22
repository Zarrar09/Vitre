// What every panel that floats over the page does (bookmarks, issue #117; the library, #158): it
// grows out of what it was asked for from, goes away on Escape, on a press outside it and when
// the focus moves on, and gives the focus back to where it was.

export class FloatingPanel {
  #el; #motion; #hooks;
  #open = false;
  #returnTo = null;        // what had the focus before
  #leaving = null;         // the animation of it going away
  #onPress = e => { if (!this.#holds(e.target)) this.#hooks.close(); };
  #onKey = e => { if (e.key === 'Escape') this.#hooks.escape(e); };

  // hooks:
  //   close()         something outside was pressed or took the focus
  //   escape(event)   Escape was pressed, anywhere
  //   holds(element)  optional: whether something outside the panel belongs to it
  //   gone()          optional: it is off the screen
  constructor(el, motion, hooks) {
    this.#el = el;
    this.#motion = motion;
    this.#hooks = hooks;
  }

  get isOpen() { return this.#open; }
  get #focused() { return this.#el.ownerDocument.activeElement; }

  // From when it is asked for, which may be before there is something to show.
  open() {
    this.#leaving?.cancel();
    this.#gone();
    this.#open = true;
    this.#returnTo = this.#focused;
    this.#listen('addEventListener');
  }

  // from: the element it grows out of, or null.
  show(from = null) {
    const el = this.#el;
    el.hidden = false;
    const rect = from?.getBoundingClientRect(), box = el.getBoundingClientRect();
    el.style.transformOrigin = rect ? `${Math.round(rect.left + rect.width / 2 - box.left)}px ${Math.round(rect.top + rect.height / 2 - box.top)}px` : '';
    this.#motion.animate(el, [{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
  }

  // restore: gives the focus back. Not after opening a page, which takes it.
  close({ restore = true } = {}) {
    this.#open = false;
    this.#listen('removeEventListener');
    if (this.#el.contains(this.#focused)) {
      if (restore) this.#returnTo?.focus?.();
      if (this.#el.contains(this.#focused)) this.#focused.blur();
    }
    this.#returnTo = null;
    this.#leaving = this.#el.hidden ? null : this.#motion.play(this.#el,
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.9)' }], { spring: 'snappy', speed: 1.8 });
    if (this.#leaving) this.#leaving.finished.then(() => this.#gone(), () => {});
    else this.#gone();
  }

  #gone() {
    this.#leaving = null;
    this.#el.hidden = true;
    this.#hooks.gone?.();
  }

  #holds(target) { return !target?.closest || this.#el.contains(target) || !!this.#hooks.holds?.(target); }

  #listen(method) {
    const doc = this.#el.ownerDocument;
    doc[method]('pointerdown', this.#onPress, true);
    doc[method]('focusin', this.#onPress, true);
    doc[method]('keydown', this.#onKey, true);
  }

  dispose() {
    if (this.#open) this.#listen('removeEventListener');
    this.#leaving?.cancel();
  }
}
