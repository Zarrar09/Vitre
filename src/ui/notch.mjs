// Docking behaviour for the sidebar: docked open, hidden behind a small notch,
// or peeking over the page after a hover, an edge push or a shortcut.

import { h } from './dom.mjs';

const EDGE_DWELL_MS = 90;

export class SidebarDock {
  #sidebar; #root; #content; #settings; #motion;
  #state = 'docked';
  #hideTimer = 0;
  #edgeTimer = 0;
  #unsubs = [];
  #tracking = false;

  constructor({ sidebar, root, content, settings, motion }) {
    this.#sidebar = sidebar;
    this.#root = root;
    this.#content = content;
    this.#settings = settings;
    this.#motion = motion;

    this.notch = h('button', { class: 'vt-notch vt-glass', 'aria-label': 'Show tabs', title: 'Show tabs', 'aria-expanded': 'false' });
    this.edge = h('div', { class: 'vt-edge', 'aria-hidden': 'true' });
    root.append(this.edge, this.notch);

    this.notch.addEventListener('pointerenter', () => this.peek());
    this.notch.addEventListener('click', () => this.peek({ focus: true }));
    this.edge.addEventListener('pointerenter', () => {
      if (!this.#settings.get('sidebar.revealOnEdge')) return;
      clearTimeout(this.#edgeTimer);
      this.#edgeTimer = setTimeout(() => this.peek(), EDGE_DWELL_MS);
    });
    this.edge.addEventListener('pointerleave', () => clearTimeout(this.#edgeTimer));

    const el = sidebar.el;
    // While peeking, follow the pointer at window level. Enter and leave events alone miss
    // the case where the panel slides in under a pointer that then never moves over it.
    this.onPointerMove = e => {
      if (e.buttons !== 0) return;
      const r = el.getBoundingClientRect();
      const inside = e.clientX <= r.right + 16 && e.clientY >= r.top - 16 && e.clientY <= r.bottom + 16;
      if (inside) this.#cancelHide(); else if (!this.#hideTimer) this.#scheduleHide();
    };
    el.addEventListener('focusin', () => this.#cancelHide());
    el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) this.#scheduleHide(); });
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.#state === 'peek') { e.stopPropagation(); this.hide(); this.notch.focus(); }
    });

    this.#unsubs.push(settings.on('sidebar.autoHide', () => this.#fromSettings(true)));
    this.#unsubs.push(settings.on('sidebar.notchSize', () => this.#applyNotchSize()));
    this.#unsubs.push(settings.on('sidebar.width', () => this.#applyOffset()));
    this.#applyNotchSize();
    this.#fromSettings(false);
  }

  get state() { return this.#state; }

  #fromSettings(animate) {
    this.#set(this.#settings.get('sidebar.autoHide') ? 'hidden' : 'docked', animate);
  }

  #applyNotchSize() {
    this.notch.dataset.size = this.#settings.get('sidebar.notchSize');
  }

  #applyOffset() {
    if (!this.#content) return;
    const docked = this.#state === 'docked';
    this.#content.style.marginInlineStart = docked ? `calc(${this.#settings.get('sidebar.width')}px + var(--vt-gap) * 2)` : '';
  }

  #cancelHide() { clearTimeout(this.#hideTimer); this.#hideTimer = 0; }

  #track(on) {
    if (on === this.#tracking) return;
    this.#tracking = on;
    const win = this.#root.ownerDocument.defaultView;
    if (on) win.addEventListener('pointermove', this.onPointerMove, { passive: true });
    else win.removeEventListener('pointermove', this.onPointerMove);
  }

  #scheduleHide() {
    if (this.#state !== 'peek') return;
    this.#cancelHide();
    this.#hideTimer = setTimeout(() => {
      this.#hideTimer = 0;
      if (this.#sidebar.el.querySelector(':focus-visible')) return;
      this.hide();
    }, this.#settings.get('sidebar.hideDelay'));
  }

  peek({ focus = false } = {}) {
    if (this.#state === 'docked') { if (focus) this.#focusActive(); return; }
    this.#cancelHide();
    this.#set('peek', true);
    if (focus) this.#focusActive();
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

    const from = animate ? getComputedStyle(el).transform : null;
    for (const a of el.getAnimations?.() ?? []) a.cancel();
    const to = shown ? 'none' : 'translateX(calc(-100% - var(--vt-gap) * 2))';
    el.style.transform = to;
    if (animate && prev !== state && from) {
      const target = getComputedStyle(el).transform;
      this.#motion.animate(el, [{ transform: from }, { transform: target }], { spring: shown ? 'snappy' : 'gentle' });
    }
    this.#applyOffset();
  }

  dispose() {
    this.#cancelHide();
    this.#track(false);
    clearTimeout(this.#edgeTimer);
    for (const u of this.#unsubs) u();
    this.notch.remove();
    this.edge.remove();
  }
}
