// What a site or an extension asks the browser, such as where you are or to be installed, comes up
// as a card beside the notch (issue #180). The card is Firefox's own panel with all that makes it
// safe: the name of the site, the short wait before its buttons work, the keys. Firefox hangs it
// from an icon in the address bar, which Vitre keeps out of sight, so it is given another place
// to hang from here. The look is in popups.css.

const GAP = 10;
const ROOM = 340;          // kept free under the top of the card, so that it ends inside the window
const CARD = 370;          // how wide a card is, for one that ends at the notch instead

export class QuestionPlace {
  #el; #root; #questions; #original;

  constructor({ win, root }) {
    this.#root = root;
    this.#questions = win.PopupNotifications;
    if (!this.#questions) return;
    this.#el = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    this.#el.className = 'vt-question-place';
    root.append(this.#el);
    // Firefox asks this function for something that shows, for each question. Its own answer is
    // asked for first: it also puts the address back that was being typed.
    this.#original = this.#questions._getVisibleAnchorElement;
    this.#questions._getVisibleAnchorElement = anchor => {
      const theirs = this.#original(anchor);
      return this.#place() ? this.#el : theirs;
    };
  }

  // Beside the notch, or beside the sidebar while that is open. Returns whether there is one.
  #place() {
    const parts = [...this.#root.querySelectorAll(':scope > .vt-sidebar, :scope > .vt-notch')];
    const side = parts.map(el => el.getBoundingClientRect()).find(r => r.width && r.right > 0 && r.left < this.#root.clientWidth);
    if (!side) return false;
    const base = this.#root.getBoundingClientRect(), onLeft = side.left < base.width / 2;
    const top = Math.max(GAP, Math.min(side.top - base.top, base.height - ROOM));
    this.#el.style.left = `${onLeft ? side.right + GAP : side.left - GAP - CARD}px`;
    this.#el.style.top = `${top}px`;
    return true;
  }

  dispose() {
    if (!this.#el) return;
    this.#questions._getVisibleAnchorElement = this.#original;
    this.#el.remove();
  }
}
