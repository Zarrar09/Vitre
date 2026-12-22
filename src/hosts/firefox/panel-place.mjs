// Panels of Firefox's hang from a button in its toolbar or an icon in its address bar. Vitre keeps
// those out of sight, so the panels would come out of nowhere. This gives them another place to
// hang from, beside the notch: what a site or an extension asks, such as where you are or to be
// installed (issue #180), and whatever else opens from something that cannot be seen, such as the
// offer to translate a page or that a password was saved (issue #211).
//
// The panels stay Firefox's own, with all that makes them safe: the name of the site, the short
// wait before the buttons of a question work, the keys. The look is in popups.css.

const GAP = 10;
const ROOM = 340;          // kept free under the top of a panel, so that it ends inside the window
const WIDTH = 370;         // of a question's card, which is hung by its left end on both sides

const canBeSeen = el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });

export class PanelPlace {
  #el; #root; #questions; #anchorOfQuestion;

  constructor({ win, root }) {
    this.#root = root;
    this.#el = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    this.#el.className = 'vt-panel-place';
    this.#el.style.width = `${WIDTH}px`;
    root.append(this.#el);
    win.document.addEventListener('popupshowing', this.#onShowing);
    this.#placeQuestions(win.PopupNotifications);
  }

  // Firefox asks this function for something that shows, for each question. Its own answer is
  // asked for first: it also puts the address back that was being typed.
  #placeQuestions(questions) {
    if (!questions) return;
    this.#questions = questions;
    this.#anchorOfQuestion = questions._getVisibleAnchorElement;
    questions._getVisibleAnchorElement = anchor => {
      const theirs = this.#anchorOfQuestion(anchor);
      return this.#place() ? this.#el : theirs;
    };
  }

  #onShowing = ({ target: panel }) => {
    const from = panel.localName === 'panel' && panel.anchorNode;
    if (!from || from === this.#el || canBeSeen(from)) return;
    const side = this.#place();
    if (side) panel.moveToAnchor(this.#el, side === 'left' ? 'bottomleft topleft' : 'bottomright topright');
  };

  // Beside the notch, or beside the sidebar while that is open. Returns which side of the window
  // that is on, or null when there is neither. The one that is away, or on its way, is inert, and
  // the other may still be coming: what counts is where it comes to rest.
  #place() {
    const side = this.#root.querySelector(':scope > :is(.vt-sidebar, .vt-notch):not([inert])');
    if (!side?.offsetWidth) return null;
    const base = this.#root.getBoundingClientRect(), left = side.offsetLeft, onLeft = left < base.width / 2;
    const top = Math.max(GAP, Math.min(side.getBoundingClientRect().top - base.top, base.height - ROOM));
    this.#el.style.left = `${onLeft ? left + side.offsetWidth + GAP : left - GAP - WIDTH}px`;
    this.#el.style.top = `${top}px`;
    return onLeft ? 'left' : 'right';
  }

  dispose() {
    this.#el.ownerDocument.removeEventListener('popupshowing', this.#onShowing);
    if (this.#questions) this.#questions._getVisibleAnchorElement = this.#anchorOfQuestion;
    this.#el.remove();
  }
}
