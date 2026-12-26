// Docking behaviour for the sidebar: docked open, hidden behind a small notch,
// or peeking over the page after a hover, an edge push or a shortcut. The notch can also stay, and
// then moves aside for the sidebar, as the page does (issue #353).

import { h, measurable, pointerIn } from './dom.mjs';
import { EdgeReach } from '../core/edge-reach.mjs';

// The window's edge beside the notch, and this far above and below it, belongs to the notch:
// reaching for it often goes past it.
const NOTCH_REACH_PX = 16;
// The pointer went past the window's edge: how long what it opened waits for it to come back.
const AWAY_MS = 900;
// Around the open panel, its gap to the window's edge with it, the pointer still counts as on it.
const AROUND_PX = 16;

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
  #atNotch = false;        // the pointer is at the edge beside the notch
  #awayTimer = 0;
  #pointer = null;         // where it is in the window, or null
  #unsubs = [];
  #tracking = false;
  #slide = null;           // the panel on its way in or out
  #step = null;            // and the page on its way aside or back
  #aside = false;          // a page has the screen to itself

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
    root.append(this.notch);

    // With the notch showing everything, hovering it shows the tabs as icons (island.mjs)
    // and a click opens the sidebar; otherwise hovering opens it.
    this.notch.addEventListener('pointerenter', () => { if (settings.get('sidebar.notch') !== 'all') this.peek(); });
    this.notch.addEventListener('click', e => { if (!this.island?.click(e)) this.peek({ focus: true }); });
    // The window hears the pointer over a page too, so nothing has to lie over the page's edge.
    const win = root.ownerDocument.defaultView;
    this.reach = new EdgeReach(() => { if (this.#state === 'hidden') this.peek(this.#pointer ? {} : { wait: AWAY_MS }); });
    this.onEdgeMove = e => this.#edgeMove(e);
    this.onWindowLeave = e => this.#windowLeave(e);
    win.addEventListener('pointermove', this.onEdgeMove, { passive: true });
    root.ownerDocument.documentElement.addEventListener('mouseleave', this.onWindowLeave);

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
      const { x, y } = pointerIn(win, e);
      if (this.#onPanel(x, y)) this.#cancelHide(); else if (!this.#hideTimer) this.#scheduleHide();
    };
    // Focus also comes back here by itself when a panel opened from the sidebar closes. If the
    // pointer left meanwhile, that is no reason to stay.
    el.addEventListener('focusin', () => { if (!this.#leftForPanel) this.#cancelHide(); });
    el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) this.#scheduleHide(); });
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !e.defaultPrevented && this.#state === 'peek') { e.stopPropagation(); this.hide(); this.notch.focus(); }
    });

    this.#unsubs.push(settings.on('sidebar.autoHide', () => this.#fromSettings(true)));
    for (const key of ['sidebar.notchSize', 'notch.thickness', 'notch.roundness', 'notch.place', 'notch.gap']) this.#unsubs.push(settings.on(key, () => this.#applyNotchShape()));
    this.#unsubs.push(settings.on('sidebar.width', () => this.#applyOffset()));
    this.#unsubs.push(settings.on('sidebar.side', () => this.#applySide()));
    this.#unsubs.push(settings.on('sidebar.keepNotch', () => this.#set(this.#state, false)));
    this.#applyNotchShape();
    this.#applySide(false);
    this.#fromSettings(false);
  }

  get state() { return this.#state; }
  // Whether the notch is in sight: instead of the sidebar, or beside it.
  get showsNotch() { return !this.#aside && (this.#state === 'hidden' || this.#keepsNotch); }
  get #keepsNotch() { return this.#settings.get('sidebar.keepNotch'); }
  get aside() { return this.#aside; }

  // While a page has the screen to itself nothing here shows or reacts (issue #189), and the page
  // is not beside a docked sidebar. Afterwards all is as it was.
  stepAside(on) {
    if (on === this.#aside) return;
    this.#aside = on;
    this.reach.reset();
    this.#cancelHide();
    if (on && this.#state === 'peek') this.#set('hidden', false);
    else this.#applyOffset();
  }

  #onPanel(x, y) {
    const box = this.#sidebar.el.getBoundingClientRect();
    const across = this.#right ? x >= box.left - AROUND_PX : x <= box.right + AROUND_PX;
    return (across && y >= box.top - AROUND_PX && y <= box.bottom + AROUND_PX) || this.#onNotch(x, y);
  }

  // On the notch that stays beside the panel, or on what is open from it.
  #onNotch(x, y) {
    if (!this.#keepsNotch) return false;
    return [this.notch, this.island?.cardEl].some(el => {
      const box = el?.getBoundingClientRect();
      return !!box?.width && x >= box.left - AROUND_PX && x <= box.right + AROUND_PX && y >= box.top - AROUND_PX && y <= box.bottom + AROUND_PX;
    });
  }

  #fromEdge(x) { return this.#right ? this.#root.ownerDocument.defaultView.innerWidth - 1 - x : x; }

  // Only while the notch has something of its own to show there.
  #besideNotch(y) {
    if (this.#settings.get('sidebar.notch') !== 'all') return false;
    if (this.island?.card) return true;
    const box = this.notch.getBoundingClientRect();
    return box.height > 0 && y >= box.top - NOTCH_REACH_PX && y <= box.bottom + NOTCH_REACH_PX;
  }

  get #watchesEdge() { return this.#state === 'hidden' && !this.#aside && this.#settings.get('sidebar.revealOnEdge'); }

  #edgeMove(e) {
    const { x, y } = this.#pointer = pointerIn(this.#root.ownerDocument.defaultView, e);
    if (!this.#watchesEdge) return;
    clearTimeout(this.#awayTimer);
    const distance = this.#fromEdge(x);
    // Over something of Vitre's, such as the settings, the edge is not the sidebar's.
    const own = this.#root.contains(e.target);
    if (!own && EdgeReach.near(distance) && e.buttons === 0 && this.#besideNotch(y)) {
      this.reach.reset();
      if (!this.#atNotch) { this.#atNotch = true; this.island?.reach(true, y); }
      return;
    }
    if (this.#atNotch) {
      this.#atNotch = false;
      if (!own) this.island?.reach(false);
    }
    if (own) this.reach.reset(); else this.reach.move({ distance, y, held: e.buttons !== 0 });
  }

  // Pushed past the edge of a window that does not fill the screen.
  #windowLeave(e) {
    this.#pointer = null;
    if (!this.#hideTimer) this.#scheduleHide();
    if (!this.#watchesEdge) return;
    const win = this.#root.ownerDocument.defaultView;
    const past = this.#fromEdge(e.clientX) <= 0 && e.clientY >= 0 && e.clientY <= win.innerHeight;
    if (!past || !this.#besideNotch(e.clientY)) { this.reach.leave({ past, y: e.clientY, held: e.buttons !== 0 }); return; }
    this.reach.reset();
    this.island?.reach(true, e.clientY);
    this.#awayTimer = setTimeout(() => { this.#atNotch = false; this.island?.reach(false); }, AWAY_MS);
  }

  // Something is dragged over the window from elsewhere, such as a link: there are no pointer events
  // while that lasts, so whoever hears of it says where it is (link-drop.mjs), or null once it left.
  // The notch does for it what the edge does.
  dragged(at) {
    this.#pointer = at;
    if (!at) { this.reach.reset(); this.#scheduleHide(); return; }
    if (this.#state === 'peek') {
      if (this.#onPanel(at.x, at.y)) this.#cancelHide(); else if (!this.#hideTimer) this.#scheduleHide();
      return;
    }
    const box = this.notch.getBoundingClientRect();
    const onNotch = at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
    if (onNotch || this.#watchesEdge) this.reach.move({ distance: onNotch ? 0 : this.#fromEdge(at.x), y: at.y });
  }

  #fromSettings(animate) {
    this.#set(this.#settings.get('sidebar.autoHide') ? 'hidden' : 'docked', animate);
  }

  // notch-cards.css works the notch's sizes out from these (issue #148).
  #applyNotchShape() {
    this.notch.dataset.size = this.#settings.get('sidebar.notchSize');
    this.#root.style.setProperty('--vt-notch-at', `${this.#settings.get('notch.place')}vh`);
    this.#root.style.setProperty('--vt-notch-gap', `${this.#settings.get('notch.gap')}px`);
    for (const [name, key] of [['--vt-notch-thick', 'notch.thickness'], ['--vt-notch-round', 'notch.roundness']]) this.#root.style.setProperty(name, String(this.#settings.get(key) / 100));
  }

  get #right() { return this.#settings.get('sidebar.side') === 'right'; }

  // The sidebar and the notch sit on the left or right edge (issue #57).
  #applySide(live = true) {
    this.#root.dataset.vtSide = this.#right ? 'right' : 'left';
    if (!live) return;
    this.#set(this.#state, false);
    this.#motion.animate(this.#sidebar.el, [{ opacity: 0 }, { opacity: 1 }], { spring: 'snappy' });
  }

  // What the panel takes up beside the page: its own width, padding included, and the gap on both
  // sides.
  get #room() {
    const { el } = this.#sidebar, shows = measurable(el);
    const width = (shows && el.offsetWidth) || this.#settings.get('sidebar.width');
    const gap = (shows && parseFloat(getComputedStyle(el).getPropertyValue('--vt-gap'))) || 8;
    return width + gap * 2;
  }

  // While the sidebar is open the page steps aside (Round 6, issue #86), so the glass never
  // sits over page text. See pagePlacement for how. Whatever moves, it gets there with a
  // transform from where it was, so the motion never resizes the page frame by frame.
  #applyOffset(animate = false) {
    const page = this.#content;
    if (!page) return;
    const shift = this.#room;
    const place = pagePlacement(this.#aside ? 'hidden' : this.#state, { shift, right: this.#right });
    this.#root.style.setProperty('--vt-sidebar-room', `${shift}px`);   // for what goes beside it
    const before = animate && this.#motion.effective !== 'off' ? page.getBoundingClientRect() : null;
    // Measured first, so an open that interrupts a close starts from where the page is.
    this.#step?.cancel();
    page.classList.toggle('vt-page-card', place.card);
    page.classList.toggle('vt-page-peek', place.peek);
    page.style.marginInlineStart = place.marginStart;
    page.style.marginInlineEnd = place.marginEnd;
    page.style.translate = place.translate;
    if (!before) return;
    const after = page.getBoundingClientRect();
    const dx = before.left - after.left, dy = before.top - after.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    this.#step = this.#motion.play(page, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { spring: 'glide' });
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
  #scheduleHide(wait = this.#settings.get('sidebar.hideDelay')) {
    if (this.#state !== 'peek') return;
    this.#cancelHide();
    this.#leftForPanel = this.#sidebar.busy;
    this.#hideTimer = setTimeout(() => {
      this.#hideTimer = 0;
      this.#leftForPanel = false;
      const el = this.#sidebar.el;
      if (this.#sidebar.busy) { this.#scheduleHide(); return; }
      // Where the pointer is, and not only :hover, which waits for it to move.
      const { x, y } = this.#pointer ?? {};
      if (el.matches(':hover') || (this.#pointer && this.#onPanel(x, y)) || el.querySelector(':focus-visible')) return;
      this.hide();
    }, wait);
  }

  // wait: how long it stays for a pointer that is not on it yet.
  peek({ focus = false, wait } = {}) {
    if (this.#state === 'docked') { if (focus) this.#focusActive(); return; }
    this.#cancelHide();
    this.#set('peek', true);
    if (focus) this.#focusActive();
    // If the pointer has already moved on (a quick brush past the notch or the edge),
    // nothing else would ever tell us, so check once after the delay.
    else this.#scheduleHide(wait);
  }

  hide() {
    if (this.#state !== 'peek') return;
    this.#set('hidden', true);
  }

  // Shortcut behaviour: flip between docked and hidden to a notch, and remember it.
  toggle() {
    this.#settings.set('sidebar.autoHide', this.#state === 'docked');
  }

  // Whether an element is in the sidebar or the notch.
  holds(el) { return this.#sidebar.el.contains(el) || this.notch.contains(el); }

  // The keys go to the tabs, or to the notch while they are away: Enter opens them from there.
  focus() {
    if (this.#state === 'hidden') this.notch.focus({ focusVisible: true });
    else this.#focusActive();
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
    const wasAt = animate ? this.notch.getBoundingClientRect().x : 0;
    this.#root.toggleAttribute('data-vt-keep-notch', this.#keepsNotch);
    this.notch.toggleAttribute('inert', shown && !this.#keepsNotch);   // it is under the sidebar, also for the keys
    if (!shown) this.#sidebar.putAway?.();
    el.toggleAttribute('inert', !shown);
    el.setAttribute('aria-hidden', String(!shown));

    const from = animate ? getComputedStyle(el).transform : null;
    this.#slide?.cancel();
    const to = shown ? 'none' : `translateX(calc(${this.#right ? '' : '-'}100% ${this.#right ? '+' : '-'} var(--vt-gap) * 2))`;
    el.style.transform = to;
    // Once hidden the panel is also made invisible, so the browser stops painting it and can
    // drop its blurred backdrop instead of keeping it in memory off screen.
    el.style.visibility = '';
    const settle = () => { if (this.#state === 'hidden') el.style.visibility = 'hidden'; };
    if (animate && prev !== state && from) {
      const target = getComputedStyle(el).transform;
      this.#slide = this.#motion.play(el, [{ transform: from }, { transform: target }], { spring: 'glide' });
      if (!shown) Promise.resolve(this.#slide?.finished).catch(() => {}).then(settle);
    } else if (!shown) {
      settle();
    }
    this.#applyOffset(animate && prev !== state);
    if (animate && this.#keepsNotch) this.#carryNotch(wasAt);
  }

  // The notch, and the pet and the card that hang on it, glide to where they are now.
  #carryNotch(from) {
    const by = from - this.notch.getBoundingClientRect().x;
    if (Math.abs(by) < 1) return;
    for (const el of [this.notch, ...this.#root.querySelectorAll(':scope > :is(.vt-pet, .vt-island-card)')]) {
      this.#motion.play(el, [{ translate: `${by}px 0px` }, { translate: '0px 0px' }], { spring: 'glide' });
    }
  }

  dispose() {
    this.#cancelHide();
    this.#track(false);
    clearTimeout(this.#awayTimer);
    this.reach.reset();
    const doc = this.#root.ownerDocument;
    doc.defaultView.removeEventListener('pointermove', this.onEdgeMove);
    doc.documentElement.removeEventListener('mouseleave', this.onWindowLeave);
    for (const u of this.#unsubs) u();
    this.notch.remove();
    if (this.#content) {
      this.#content.classList.remove('vt-page-card');
      this.#content.style.marginInlineStart = this.#content.style.marginInlineEnd = '';
    }
  }
}
