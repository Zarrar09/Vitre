// A small glass panel that grows out of what opened it and belongs to it. It goes when a press
// lands elsewhere, on Escape, and when focus moves out, and gives focus back to where it was.
// What is inside is up to the owner.

const EDGE = 8;   // pixels kept free at the edges of the window
const GAP = 10;   // between the panel and what it was opened from

export class Popover {
  #motion; #anchor = null; #returnTo = null; #onClose; #closing = null; #size;

  // el: the panel, already in the window's root and hidden. onClose: called as it goes.
  constructor({ el, motion, onClose = null }) {
    this.el = el;
    this.#motion = motion;
    this.#onClose = onClose;
    el.classList.add('vt-popover', 'vt-glass');
    el.setAttribute('role', 'dialog');
    el.tabIndex = -1;
    el.hidden = true;
    // It stays beside what opened it when what is inside grows.
    const Observer = el.ownerDocument.defaultView?.ResizeObserver;
    this.#size = Observer ? new Observer(() => { if (this.isOpen) this.#place(); }) : null;
    this.onOutside = e => { if (!el.contains(e.target) && !this.#anchor?.contains(e.target)) this.close({ restore: false }); };
    this.onKey = e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
    };
  }

  get isOpen() { return !!this.#anchor; }

  open(anchor) {
    this.#closing?.cancel();
    this.#closing = null;
    const doc = this.el.ownerDocument;
    if (!this.isOpen) {
      this.#returnTo = doc.activeElement;
      this.#listen('addEventListener');
      this.#size?.observe(this.el);
    }
    this.#anchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    this.el.hidden = false;
    this.#place();
    this.#motion.animate(this.el, [{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
  }

  close({ restore = true } = {}) {
    if (!this.isOpen) return;
    this.#anchor.setAttribute('aria-expanded', 'false');
    this.#anchor = null;
    this.#listen('removeEventListener');
    this.#size?.disconnect();
    const { activeElement } = this.el.ownerDocument;
    if (this.el.contains(activeElement)) {
      if (restore) this.#returnTo?.focus?.({ preventScroll: true });
      else activeElement.blur();
    }
    this.#returnTo = null;
    this.#onClose?.();
    const hide = () => { this.#closing = null; this.el.hidden = true; };
    this.#closing = this.#motion.play(this.el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.9)' }], { spring: 'snappy', speed: 1.8 });
    if (this.#closing) this.#closing.finished.then(hide, () => {});
    else hide();
  }

  // Above what opened it in the lower half of the window and below it in the upper half, over
  // its middle as far as the window allows.
  #place() {
    const { el } = this, style = el.style;
    const root = el.offsetParent.getBoundingClientRect(), from = this.#anchor.getBoundingClientRect();
    const x = from.left + from.width / 2 - root.left, w = el.offsetWidth, hgt = el.offsetHeight;
    const above = from.top - root.top > root.height / 2;
    const left = Math.max(EDGE, Math.min(x - w / 2, root.width - w - EDGE));
    const top = above ? from.top - root.top - GAP - hgt : from.bottom - root.top + GAP;
    style.left = `${Math.round(left)}px`;
    style.top = `${Math.round(Math.max(EDGE, Math.min(top, root.height - hgt - EDGE)))}px`;
    style.transformOrigin = `${Math.round(x - left)}px ${above ? '100%' : '0'}`;
  }

  #listen(method) {
    const doc = this.el.ownerDocument;
    doc[method]('pointerdown', this.onOutside, true);
    doc[method]('focusin', this.onOutside, true);
    doc[method]('keydown', this.onKey, true);
  }

  dispose() {
    this.close({ restore: false });
    this.#closing?.cancel();
    this.el.remove();
  }
}
