// The options of Firefox's find bar behind one button (issue #180): highlight all, match case,
// whole words and accents, as a menu in place of four boxes in a row. Firefox's own boxes stay
// in the bar, out of sight, and the menu presses them, so what they do is still Firefox's.
// The look is in find-bar.css.

const OPTIONS = ['highlight', 'find-case-sensitive', 'find-entire-word', 'find-match-diacritics'];
const LABEL = 'Search options';

export class FindBarOptions {
  #doc; #container;

  constructor({ win }) {
    this.#doc = win.document;
    this.#container = win.gBrowser.tabContainer;
    this.#container.addEventListener('TabFindInitialized', this.#onFindBar);
    for (const tab of win.gBrowser.tabs) if (win.gBrowser.isFindBarInitialized(tab)) this.#addTo(tab._findBar);
  }

  #onFindBar = e => this.#addTo(e.target._findBar);

  #addTo(bar) {
    if (!bar || bar.querySelector('.vt-find-options')) return;
    const boxes = OPTIONS.map(id => bar.getElement(id));
    const menu = this.#doc.createXULElement('menupopup');
    menu.addEventListener('popupshowing', () => menu.replaceChildren(...boxes.map(box => this.#item(box))));
    const button = this.#doc.createXULElement('toolbarbutton');
    button.className = 'vt-find-options tabbable';
    button.setAttribute('type', 'menu');
    button.setAttribute('tooltiptext', LABEL);
    button.setAttribute('aria-label', LABEL);
    button.append(menu);
    bar.getElement('findbar-container').append(button);
  }

  #item(box) {
    const item = this.#doc.createXULElement('menuitem');
    item.setAttribute('type', 'checkbox');
    item.setAttribute('label', box.label);
    item.toggleAttribute('checked', box.checked);
    item.addEventListener('command', () => box.click());
    return item;
  }

  dispose() { this.#container.removeEventListener('TabFindInitialized', this.#onFindBar); }
}
