// Docking behaviour for the sidebar: docked open, hidden behind a small notch,
// or peeking over the page after a hover, an edge push or a shortcut.

import { h } from './dom.mjs';

// Long enough that sliding along the edge on the way somewhere does not open the sidebar.
const EDGE_DWELL_MS = 160;
// The edge beside the notch belongs to the notch: reaching for it often overshoots to x 0.
const NOTCH_GUARD_PX = 40;

// Where the page goes for each sidebar state (issue #118).
//   docked  the page is resized once to sit beside the sidebar, as a card. Docking is a choice
//           that lasts, so one layout is worth it.
//   peek    the sidebar is passing through, so the page keeps its size and only slides aside,
//           which the compositor does without the page laying itself out again. Resizing a
//           heavy page on every hover is what made the opening stutter. Its far edge runs
//           past the window meanwhile.
//   hidden  back in place.
export function pagePlacement(state, { shift, right = false }) {
  const docked = state === 'docked', peek = state === 'peek';
  const margin = docked ? `${shift}px` : '';
  return {
    card: docked,
    peek,
    marginStart: right ? '' : margin,
    marginEnd: right ? margin : '',
    translate: peek ? `${right ? -shift : shift}px 0px` : '',
  };
}

export class SidebarDock {
  #sidebar; #root; #content; #settings; #motion;
  #state = 'docked';
  #hideTimer = 0;
  #leftForPanel = false;   // the pointer left while a panel hung from the sidebar
  #edgeTimer = 0;
  #unsubs = [];
  #tracking = false;

  constructor({ sidebar, root, content, settings, motion }) {
    this.#sidebar = sidebar;
    this.#root = root;
    this.#content = content;
    this.#settings = settings;
    this.#motion = motion;

    // A div acting as a button: Firefox sends every click inside a real <button> to the
    // button itself, so the island's icons could never be clicked (issue #104).
    this.notch = h('div', { class: 'vt-notch', role: 'button', tabindex: '0', 'aria-label': 'Show tabs', title: 'Show tabs', 'aria-expanded': 'false' });
    this.notch.addEventListener('keydown', e => {
      if (e.target !== this.notch || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      if (!this.island?.click(e)) this.peek({ focus: true });
    });
    this.edge = h('div', { class: 'vt-edge', 'aria-hidden': 'true' });
    root.append(this.edge, this.notch);

    // With the notch showing everything, hovering it shows the tabs as icons (island.mjs)
    // and a click opens the sidebar; otherwise hovering opens it.
    this.notch.addEventListener('pointerenter', () => { if (settings.get('sidebar.notch') !== 'all') this.peek(); });
    this.notch.addEventListener('click', e => { if (!this.island?.click(e)) this.peek({ focus: true }); });
    const atEdge = e => {
      if (!this.#settings.get('sidebar.revealOnEdge')) return;
      if (this.#besideNotch(e.clientY)) { clearTimeout(this.#edgeTimer); this.#edgeTimer = 0; this.island?.reach(e.clientY); return; }
      if (!this.#edgeTimer) this.#edgeTimer = setTimeout(() => { this.#edgeTimer = 0; this.peek(); }, EDGE_DWELL_MS);
    };
    this.edge.addEventListener('pointerenter', atEdge);
    this.edge.addEventListener('pointermove', atEdge);
    this.edge.addEventListener('pointerleave', () => { clearTimeout(this.#edgeTimer); this.#edgeTimer = 0; this.island?.reach(null); });

    const el = sidebar.el;
    // Leaving the panel hides it after the delay. In Firefox, pointer events over web
    // content never reach the browser chrome, so leaving is the one signal that always
    // arrives; the hide check then asks :hover whether the pointer came back.
    el.addEventListener('pointerenter', () => this.#cancelHide());
    el.addEventListener('pointerleave', () => this.#scheduleHide());
    // Over the chrome itself, window level tracking also covers the panel sliding in under
    // a pointer that then never crosses its edge.
    this.onPointerMove = e => {
      if (e.buttons !== 0) return;
      const r = el.getBoundingClientRect();
      const across = this.#right ? e.clientX >= r.left - 16 : e.clientX <= r.right + 16;
      const inside = across && e.clientY >= r.top - 16 && e.clientY <= r.bottom + 16;
      if (inside) this.#cancelHide(); else if (!this.#hideTimer) this.#scheduleHide();
    };
    // Focus also comes back here by itself when a panel opened from the sidebar closes. If the
    // pointer left meanwhile, that is no reason to stay.
    el.addEventListener('focusin', () => { if (!this.#leftForPanel) this.#cancelHide(); });
    el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) this.#scheduleHide(); });
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.#state === 'peek') { e.stopPropagation(); this.hide(); this.notch.focus(); }
    });

    this.#unsubs.push(settings.on('sidebar.autoHide', () => this.#fromSettings(true)));
    this.#unsubs.push(settings.on('sidebar.notchSize', () => this.#applyNotchSize()));
    this.#unsubs.push(settings.on('sidebar.width', () => this.#applyOffset()));
    this.#unsubs.push(settings.on('sidebar.side', () => this.#applySide()));
    this.#applyNotchSize();
    this.#applySide(false);
    this.#fromSettings(false);
  }

  get state() { return this.#state; }

  #besideNotch(y) {
    if (this.island?.hovered) return true;
    const r = this.notch.getBoundingClientRect();
    return r.height > 0 && y >= r.top - NOTCH_GUARD_PX && y <= r.bottom + NOTCH_GUARD_PX;
  }

  #fromSettings(animate) {
    this.#set(this.#settings.get('sidebar.autoHide') ? 'hidden' : 'docked', animate);
  }

  #applyNotchSize() {
    this.notch.dataset.size = this.#settings.get('sidebar.notchSize');
  }

  get #right() { return this.#settings.get('sidebar.side') === 'right'; }

  // The sidebar, the notch and the edge strip sit on the left or right edge (issue #57).
  #applySide(live = true) {
    this.#root.dataset.vtSide = this.#right ? 'right' : 'left';
    if (!live) return;
    this.#set(this.#state, false);
    this.#motion.animate(this.#sidebar.el, [{ opacity: 0 }, { opacity: 1 }], { spring: 'snappy' });
  }

  // While the sidebar is open the page steps aside (Round 6, issue #86), so the glass never
  // sits over page text. See pagePlacement for how. Whatever moves, it gets there with a
  // transform from where it was, so the motion never resizes the page frame by frame.
  #applyOffset(animate = false) {
    const page = this.#content;
    if (!page) return;
    // The panel's own width, padding included, so the page starts clear of it.
    const width = this.#sidebar.el.offsetWidth || this.#settings.get('sidebar.width');
    const gap = parseFloat(getComputedStyle(page).getPropertyValue('--vt-gap')) || 8;
    const place = pagePlacement(this.#state, { shift: width + gap * 2, right: this.#right });
    const before = animate && this.#motion.effective !== 'off' ? page.getBoundingClientRect() : null;
    // Measured first, so an open that interrupts a close starts from where the page is.
    for (const a of page.getAnimations?.() ?? []) a.cancel();
    page.classList.toggle('vt-page-card', place.card);
    page.classList.toggle('vt-page-peek', place.peek);
    page.style.marginInlineStart = place.marginStart;
    page.style.marginInlineEnd = place.marginEnd;
    page.style.translate = place.translate;
    if (!before) return;
    const after = page.getBoundingClientRect();
    const dx = before.left - after.left, dy = before.top - after.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    this.#motion.animate(page, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { spring: 'glide' });
  }

  #cancelHide() { clearTimeout(this.#hideTimer); this.#hideTimer = 0; this.#leftForPanel = false; }

  #track(on) {
    if (on === this.#tracking) return;
    this.#tracking = on;
    const win = this.#root.ownerDocument.defaultView;
    if (on) win.addEventListener('pointermove', this.onPointerMove, { passive: true });
    else win.removeEventListener('pointermove', this.onPointerMove);
  }

  // Hides after the delay unless the pointer is over the panel, keyboard focus is in it,
  // or its menu or a drag is in progress.
  #scheduleHide() {
    if (this.#state !== 'peek') return;
    this.#cancelHide();
    this.#leftForPanel = this.#sidebar.busy;
    this.#hideTimer = setTimeout(() => {
      this.#hideTimer = 0;
      this.#leftForPanel = false;
      const el = this.#sidebar.el;
      if (this.#sidebar.busy) { this.#scheduleHide(); return; }
      if (el.matches(':hover') || el.querySelector(':focus-visible')) return;
      this.hide();
    }, this.#settings.get('sidebar.hideDelay'));
  }

  peek({ focus = false } = {}) {
    if (this.#state === 'docked') { if (focus) this.#focusActive(); return; }
    this.#cancelHide();
    this.#set('peek', true);
    if (focus) this.#focusActive();
    // If the pointer has already moved on (a quick brush past the notch or the edge),
    // nothing else would ever tell us, so check once after the delay.
    else this.#scheduleHide();
  }

  hide() {
    if (this.#state !== 'peek') return;
    this.#set('hidden', true);
  }

  // Shortcut behaviour: flip between docked and hidden to a notch, and remember it.
  toggle() {
    this.#settings.set('sidebar.autoHide', this.#state === 'docked');
  }

  #focusActive() {
    const row = this.#sidebar.el.querySelector('.vt-tab[tabindex="0"]');
    row?.focus({ preventScroll: false });
  }

  #set(state, animate) {
    const prev = this.#state;
    this.#state = state;
    const el = this.#sidebar.el;
    const shown = state !== 'hidden';
    this.#root.dataset.vtSidebar = state;
    this.#track(state === 'peek');
    this.notch.setAttribute('aria-expanded', String(shown));
    el.toggleAttribute('inert', !shown);
    el.setAttribute('aria-hidden', String(!shown));
    if (!shown) this.#sidebar.onHide?.();

    const from = animate ? getComputedStyle(el).transform : null;
    for (const a of el.getAnimations?.() ?? []) a.cancel();
    const to = shown ? 'none' : `translateX(calc(${this.#right ? '' : '-'}100% ${this.#right ? '+' : '-'} var(--vt-gap) * 2))`;
    el.style.transform = to;
    // Once hidden the panel is also made invisible, so the browser stops painting it and can
    // drop its blurred backdrop instead of keeping it in memory off screen.
    el.style.visibility = '';
    const settle = () => { if (this.#state === 'hidden') el.style.visibility = 'hidden'; };
    if (animate && prev !== state && from) {
      const target = getComputedStyle(el).transform;
      const run = this.#motion.animate(el, [{ transform: from }, { transform: target }], { spring: 'glide' });
      if (!shown) run.then(settle);
    } else if (!shown) {
      settle();
    }
    this.#applyOffset(animate && prev !== state);
  }

  dispose() {
    this.#cancelHide();
    this.#track(false);
    clearTimeout(this.#edgeTimer);
    for (const u of this.#unsubs) u();
    this.notch.remove();
    this.edge.remove();
    if (this.#content) {
      this.#content.classList.remove('vt-page-card');
      this.#content.style.marginInlineStart = this.#content.style.marginInlineEnd = '';
    }
  }
}
