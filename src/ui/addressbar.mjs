// Hides the address bar until it is wanted. The bar itself belongs to the host (Firefox's
// urlbar, or the harness's fake one); this module only decides when it shows and marks
// the target element, so CSS can float it in over the page:
//
//   data-vt-addressbar="auto" | "always"   follows the layout.addressBar setting, unless the window
//                                          is one where the bar is always there
//   data-vt-addressbar-at="top" | "centre" | "bottom" | "home"   where the bar comes in
//   data-vt-urlbar="shown"                 set while the bar is in (auto mode only), and "away" once a
//                                          start page was left: out of sight without a fade, as
//                                          its place there is gone
//   data-vt-home                           set on a start page, where the bar stays in,
//                                          large, in the middle of the window (issue #55);
//                                          "leaving" while the page it was sent to is on its way
//
// It shows when its input takes focus (Ctrl+L, Alt+D and F6 all focus it), when the
// pointer rests on a thin strip along the top edge, or when the strip is clicked. It leaves
// when focus moves elsewhere (which is also what happens after navigating), on Escape with
// no suggestions open, or when a pointer that only hovered it in moves away.
//
// bar:    element holding the whole address bar, its suggestions included
// input:  the text field inside it
// popupOpen(): true while suggestions are showing (Escape closes those first)
// busy():  true while something anchored to the bar is open, such as the site info panel
// leave(): moves focus back to the page

const HOVER_DELAY = 140;
const LEAVE_DELAY = 420;

export class AddressBar {
  #s; #root; #target; #bar; #input; #popupOpen; #busy; #leave; #always;
  #strip; #shown = false; #hovering = false; #home = false;
  #timer = null; #offs = [];

  get bar() { return this.#bar; }

  constructor({ settings, root, target, bar, input, always = false, popupOpen = () => false, busy = () => false, leave = () => input.blur() }) {
    this.#s = settings;
    this.#root = root;
    this.#target = target;
    this.#bar = bar;
    this.#input = input;
    this.#popupOpen = popupOpen;
    this.#busy = busy;
    this.#leave = leave;
    this.#always = always;

    const doc = root.ownerDocument;
    const strip = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    strip.className = 'vt-topstrip';
    strip.setAttribute('aria-hidden', 'true');
    Object.assign(strip.style, { position: 'absolute', top: '0', left: '0', right: '0', height: '6px', zIndex: '5' });
    root.append(strip);
    this.#strip = strip;

    const on = (el, type, fn, opts) => { el.addEventListener(type, fn, opts); this.#offs.push(() => el.removeEventListener(type, fn, opts)); };
    on(input, 'focus', () => this.show());
    on(bar, 'focusout', () => this.#later(0, () => this.#settle()));
    on(input, 'keydown', e => {
      // Seen before the bar's own handler, so an open suggestion list closes first.
      if (e.key !== 'Escape' || !this.auto || this.#home || this.#popupOpen()) return;
      this.#later(0, () => { this.hide(); this.#leave(); });
    }, true);
    on(strip, 'pointerenter', () => { this.#hovering = true; this.#later(HOVER_DELAY, () => this.show()); });
    on(strip, 'pointerleave', () => { this.#hovering = false; this.#later(LEAVE_DELAY, () => this.#settle()); });
    // A click, not the press: the host may move its window by what lies there.
    on(strip, 'click', () => this.show({ focus: true }));
    on(bar, 'pointerenter', () => { this.#hovering = true; this.#clear(); });
    on(bar, 'pointerleave', () => { this.#hovering = false; this.#later(LEAVE_DELAY, () => this.#settle()); });

    this.#offs.push(settings.on('layout.addressBar', () => this.#apply()));
    this.#offs.push(settings.on('layout.addressBarPosition', () => this.#apply()));
    this.#apply();
  }

  get auto() { return !this.#always && this.#s.get('layout.addressBar') !== 'always'; }
  get shown() { return !this.auto || this.#shown; }
  get strip() { return this.#strip; }
  get home() { return this.#home; }

  // On a start page the bar is the page: it stays in until the tab goes somewhere else.
  setHome(on, { isLeaving = false } = {}) {
    if (on) this.#target.dataset.vtHome = isLeaving ? 'leaving' : '';
    if (on === this.#home) return;
    this.#home = on;
    this.#place();
    if (on) this.show();
    else {
      delete this.#target.dataset.vtHome;
      if (this.auto && this.#shown) this.#target.dataset.vtUrlbar = 'away';
      this.#later(0, () => this.#settle());
    }
  }

  show({ focus = false } = {}) {
    this.#clear();
    if (this.auto) {
      this.#shown = true;
      this.#target.dataset.vtUrlbar = 'shown';
    }
    if (focus && !this.#hasFocus()) {
      this.#input.focus();
      this.#input.select?.();
    }
  }

  hide() {
    this.#clear();
    if (!this.#shown) return;
    this.#shown = false;
    if (this.#target.dataset.vtUrlbar === 'shown') delete this.#target.dataset.vtUrlbar;
  }

  toggle() { if (this.shown && this.auto) this.hide(); else this.show({ focus: true }); }

  // Call when something anchored to the bar closes, so the bar can leave if it is no longer used.
  settle() { this.#later(0, () => this.#settle()); }

  dispose() {
    this.#clear();
    for (const off of this.#offs) off();
    this.#offs = [];
    this.#strip.remove();
    delete this.#target.dataset.vtUrlbar;
    delete this.#target.dataset.vtAddressbar;
    delete this.#target.dataset.vtAddressbarAt;
    delete this.#target.dataset.vtHome;
  }

  #apply() {
    const auto = this.auto;
    this.#target.dataset.vtAddressbar = auto ? 'auto' : 'always';
    this.#place();
    // Keyboard only: Ctrl+L, Alt+D and F6 still bring the bar in, the top edge does not.
    this.#strip.hidden = !auto || this.#s.get('layout.addressBar') === 'keyboard only';
    if (!auto) { this.#shown = false; delete this.#target.dataset.vtUrlbar; } else if (this.#hasFocus()) this.show();
  }

  #place() {
    const at = this.#s.get('layout.addressBarPosition');
    this.#target.dataset.vtAddressbarAt = this.#home ? 'home' : at === 'centre' || at === 'bottom' ? at : 'top';
    // The edge strip follows a bar at the bottom.
    Object.assign(this.#strip.style, at === 'bottom' ? { top: '', bottom: '0' } : { top: '0', bottom: '' });
  }

  #hasFocus() {
    const active = this.#bar.ownerDocument?.activeElement;
    return !!active && (active === this.#input || this.#bar.contains(active));
  }

  #settle() {
    if (!this.#shown) return;
    if (this.#home || this.#hovering || this.#hasFocus() || this.#busy()) this.show(); else this.hide();
  }

  #later(ms, fn) {
    this.#clear();
    this.#timer = setTimeout(() => { this.#timer = null; fn(); }, ms);
  }

  #clear() {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }
}
