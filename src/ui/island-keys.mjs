// The notch by keyboard (issue #270): Up and Down on it open the column and go through what is in
// it, with Shift they move a pinned tab, Enter presses that, the Menu key opens its menu, and
// Escape or leaving folds it.
//
// The focus stays on the notch. What is in the column is drawn anew whenever a tab changes, and a
// focus in there would be lost with it. So the notch says which thing it is at, as a list box says
// it of its options, and follow() finds that thing again after a change.

const MARK = 'vt-at';

export class IslandKeys {
  #notch; #column;
  #open = false;
  #at = null;      // the thing the keys are at,
  #index = 0;      // and where it was
  #ids = 0;
  #unlisten;

  // column: { show(), fold(), items(), press(item), menu(item), move(item, by) }. show opens it,
  // where it can be opened just now, and items are the elements in it that can be pressed.
  constructor(notch, column) {
    this.#notch = notch;
    this.#column = column;
    const onKey = e => this.#onKey(e), onBlur = () => this.end();
    // Before the dock, for which Enter on the notch means the sidebar.
    notch.addEventListener('keydown', onKey, { capture: true });
    notch.addEventListener('blur', onBlur);
    this.#unlisten = () => {
      notch.removeEventListener('keydown', onKey, { capture: true });
      notch.removeEventListener('blur', onBlur);
    };
  }

  // Whether the keys hold the column open.
  get isOpen() { return this.#open; }

  end() {
    if (!this.#open) return;
    this.#open = false;
    this.#mark(null);
    this.#notch.setAttribute('role', 'button');
    this.#column.fold();
  }

  // After the notch was drawn: what the keys were at may be another element now, or gone. So may
  // the column, as when a timer ends.
  follow() {
    if (!this.#open) return;
    const items = this.#column.items();
    if (!items.length) this.end();
    else if (this.#at && !items.includes(this.#at)) this.#mark(sameIn(items, this.#at) ?? items[Math.min(this.#index, items.length - 1)]);
  }

  #onKey(e) {
    if (e.target !== this.#notch || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    if (!this.#act(e)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  // True when the key was for the column.
  #act(e) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && !(e.shiftKey && this.#at)) return this.#step(step);
    if (!this.#open) return false;
    if (step) { this.#column.move(this.#at, step); return true; }
    if (e.key === 'Escape') { this.end(); return true; }
    if (!this.#at) return false;
    switch (e.key) {
      case 'Home': this.#mark(this.#column.items()[0]); return true;
      case 'End': this.#mark(this.#column.items().at(-1)); return true;
      case 'Enter': case ' ': this.#column.press(this.#at); return true;
      case 'ContextMenu': this.#column.menu(this.#at); return true;
      case 'F10': if (e.shiftKey) this.#column.menu(this.#at); return e.shiftKey;
      default: return false;
    }
  }

  #step(by) {
    if (!this.#open) {
      this.#open = true;
      this.#column.show();
    }
    const items = this.#column.items();
    if (!items.length) { this.end(); return false; }   // it shows something else, or never opens
    // From nowhere, down leads to the first and up to the last.
    const from = this.#at ? items.indexOf(this.#at) : by > 0 ? -1 : 0;
    this.#mark(items[(from + by + items.length) % items.length]);
    return true;
  }

  #mark(item) {
    this.#at?.classList.remove(MARK);
    this.#at = item;
    if (!item) { this.#notch.removeAttribute('aria-activedescendant'); return; }
    this.#index = this.#column.items().indexOf(item);
    item.classList.add(MARK);
    item.id ||= `vt-island-item-${++this.#ids}`;
    item.setAttribute('role', 'button');
    item.setAttribute('aria-label', item.title);
    // A button has nothing in it to be at.
    this.#notch.setAttribute('role', 'toolbar');
    this.#notch.setAttribute('aria-activedescendant', item.id);
  }

  dispose() {
    this.#unlisten();
    this.#open = false;
  }
}

// The same thing, or the same tab where it has gone to another part of the column.
function sameIn(items, { dataset: was }) {
  const like = (...names) => items.find(el => names.every(name => el.dataset[name] === was[name]));
  return like('act', 'tab', 'widget') ?? (was.tab ? like('tab') : null);
}
