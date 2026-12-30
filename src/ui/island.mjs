// The notch as an island (issue #85, Round 6). At rest it is a small black pill a little way
// in from the window's edge, and it grows only while something is happening: a tab playing
// sound shows its icon and a level meter, the pill fills while the current page loads, a
// download shows a ring and then a tick, a page just bookmarked shows a star (issue #117), and
// a running timer or stopwatch (issue #105) shows its time. While a page uses the camera, the
// microphone or the screen a light is on in all of these (issue #240). A finished timer stays until it is dismissed, or clears itself (issue #130).
//
// Drawing: the pill is only a shape that springs from size to size (spring-box.mjs). What
// it shows is a body laid out at its final size in the middle of the pill, which clips it. So
// nothing inside reflows while the shape moves: a new body fades in as the old one fades out.
//
// Hovering shows the tabs pinned to the notch as icons, a slot that pins the current one, what
// is playing, and the chosen widgets at the foot. The other tabs are in the sidebar (issue #146),
// which has its button here.
// Everything follows events. While nothing happens nothing runs: the meter and the fill are
// CSS animations that exist only while they show, the tick goes when its animation ends, and
// a running timer redraws only when the number it shows changes.

import { h, measurable } from './dom.mjs';
import { oncePerFrame } from '../core/frame.mjs';
import { NOTCH_KEYS, notchTabs } from '../core/notch-tabs.mjs';
import { islandState, tabsThatFit } from '../core/island-state.mjs';
import { inUse, usesOf } from '../core/in-use.mjs';
import { PlayedTabs } from '../core/played-tabs.mjs';
import { TabNews } from '../core/news.mjs';
import { keepInside, shrinkFor } from '../core/notch-place.mjs';
import { ISLAND_STATES } from './island-states.mjs';
import { IslandColumn } from './island-column.mjs';
import { tellClock } from './clock-face.mjs';
import { markDownloads, pinsPart } from './island-parts.mjs';
import { inUseText, lightsPart, stopText } from './notch-in-use.mjs';
import { carryTab } from './island-drag.mjs';
import { Menu } from './menu.mjs';
import { SpringBox } from './spring-box.mjs';
import { others, popIn, sharedPlaces, travel } from './shared-parts.mjs';
import { IslandKeys } from './island-keys.mjs';
import { keepTabIn, stopsIn } from './tab-loop.mjs';

const ENTER_MS = 60;
const LEAVE_MS = 320;
const SIGN_MS = 600;     // resting on the sign of a new tab this long, without a click, opens the column
const CARD_LEAVE_MS = 700;
const TICK_MS = 5000;    // the tick of a finished download goes after this long
const SETTLE_MS = 1200;  // after a tab was dropped, the column stays at least this long
const DWELL_MS = 450;    // resting on a playing tab this long opens its controls
const CARD_WIDTH = 260;   // a widget's card that says no other, and the space around what is in it
const CARD_PADDING = 16;
const HAS_CARD = '[data-act="media"], [data-act="use"]';   // tabs with a card of controls
const EDGE = 8;           // the column stays this far inside the window
const PET_ROOM = 32;      // and leaves this much more above it for the pet

const middleOf = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

export class NotchIsland {
  #notch; #model; #tabs; #settings; #actions; #tools; #motion;
  #moving;               // the motion of tabs that are carried, which has a switch
  #states;               // the name of each state -> how it looks
  #download = null;
  #fresh = false;        // a file finished just now and the downloads were not looked at since
  #tickOff = 0;          // the wait before its tick goes by itself
  #still = false;        // nothing opens it: the pet on it is being stroked
  #note = null;          // what shows for a moment (islandState)
  #hovered = false;
  #enterTimer = 0;
  #leaveTimer = 0;
  #tick = 0;
  #look = '';            // what is drawn depends on this alone,
  #lit = '';             // on what the light is on for
  #pinsLook = '';        // and on the pinned tabs
  #unsubs = [];
  #card = null;          // { name, view, tab, hover } while a widget's or a tab's card is open
  #dwell = 0;            // the wait before a playing tab under the pointer opens its controls
  #settleUntil = 0;      // after a drop, the column folds no sooner than this
  #dwellKey = null;
  #pointerY = 0;
  #shift = 0;            // how far the open column is moved, to keep something under the pointer
  #played = new PlayedTabs();   // what is in the playing section
  #news = new TabNews();        // what came in at the pinned tabs
  #cardLeave = 0;
  #outside = null;
  #cardFrom = { middle: 0, top: 0 };   // the height it was opened from, and where it went
  #body = null;          // what the pill shows now
  #isPrivate;
  #keys;                 // opens the column and goes through it by keyboard
  #shape; #cardShape;    // the springs of the pill and of the card
  #enter; #leave;

  // actions: { newTab(), openBookmarks(from), focusPage(), panelOpenFrom(el) }, all but the first
  // optional; panelOpenFrom says whether a popup of the browser's hangs from something in el. tools: a NotchTools, or null for no widgets.
  // isPrivate: whether the window is, which the notch says at rest.
  constructor({ notch, model, tabs, downloads = null, settings, actions, tools = null, motion = null, isPrivate = false }) {
    this.#isPrivate = isPrivate;
    this.#notch = notch;
    this.#model = model;
    this.#tabs = tabs;
    this.#settings = settings;
    this.#actions = actions;
    this.#tools = tools;
    this.#motion = motion;
    this.#moving = motion.behind(() => settings.get('motion.tabs'));
    this.#states = {
      ...ISLAND_STATES,
      peek: new IslandColumn({ settings, tools, motion, canPin: !!tabs.setNotch, hasBookmarks: !!actions.openBookmarks }),
    };
    this.cardEl = h('div', { class: 'vt-island-card', role: 'dialog', tabindex: '-1', hidden: true });
    notch.after(this.cardEl);
    this.#shape = new SpringBox(notch, motion);
    this.#cardShape = new SpringBox(this.cardEl, motion);
    this.#keys = new IslandKeys(notch, {
      show: () => this.#say(null),
      fold: () => this.render(),
      items: () => (this.state === 'peek' ? [...this.#body.children].filter(el => el.dataset.act) : []),
      press: item => this.#pressByKey(item),
      menu: item => this.#menuFor(item, middleOf(item), this.#notch),
      move: (item, by) => this.#moveBy(item.dataset.tab, by),
    });
    // A new tab is several changes in a row: added, chosen, loading.
    const redraw = oncePerFrame(notch.ownerDocument.defaultView, () => this.#redraw());
    this.#unsubs.push(model.on('change', redraw), redraw.cancel);
    for (const key of ['sidebar.notch', 'notch.pins']) this.#unsubs.push(settings.on(key, () => this.render()));
    for (const key of ['sidebar.notchSize', 'notch.thickness', 'notch.place', 'notch.pet']) this.#unsubs.push(settings.on(key, () => this.#fit()));
    const win = notch.ownerDocument.defaultView, onResize = () => this.#fit();
    win?.addEventListener?.('resize', onResize);
    this.#unsubs.push(() => win?.removeEventListener?.('resize', onResize));
    if (downloads) this.#unsubs.push(downloads.on('change', d => {
      this.#download = d;
      if (d.done && this.#card?.name !== 'downloads') this.#tickOn();
      if (d.active) this.#fresh = false;   // the ring has it now
      this.render();
      this.#markDownloads();
    }));
    if (tools) this.#unsubs.push(tools.on(() => this.#redraw()));
    // A short wait before growing, so a pointer passing by does not open it, and a longer
    // one before shrinking, so slipping off the edge while reaching for + keeps it (#104).
    const enter = () => {
      clearTimeout(this.#leaveTimer);
      if (this.#hovered || this.#still) return;
      clearTimeout(this.#enterTimer);
      this.#enterTimer = setTimeout(() => {
        this.#hovered = true;
        this.render();
        if (this.state === 'opened') this.#enterTimer = setTimeout(() => this.#say(null), SIGN_MS);
      }, ENTER_MS);
    };
    const leave = () => {
      this.#stopDwell();
      // A card the pointer opened goes with it, unless the pointer went into the card.
      if (this.#card?.hover) this.#cardLeaveSoon();
      clearTimeout(this.#enterTimer);
      clearTimeout(this.#leaveTimer);
      this.#leaveTimer = setTimeout(() => { this.#hovered = false; this.render(); }, Math.max(LEAVE_MS, this.#settleUntil - Date.now()));
    };
    this.#enter = enter;
    this.#leave = leave;
    notch.addEventListener('pointerenter', e => { this.#pointerY = e.clientY; enter(); });
    notch.addEventListener('pointerleave', leave);
    // Resting on a tab that plays or is in use opens its controls, as a click does (issue #115). Only a pointer
    // that moved there counts, or one that was on it before the column grew (#keepUnder). The
    // widgets wait for a click: the pointer often passes them on its way (issue #172).
    notch.addEventListener('pointermove', e => {
      this.#pointerY = e.clientY;
      if (e.movementX || e.movementY) this.#dwellOn(e.target.closest?.(HAS_CARD));
    });
    // Right-click a tab's icon to pin it to the notch or take it off, or to close it, and a
    // widget's to take that off.
    notch.addEventListener('contextmenu', e => {
      const item = e.target.closest?.('[data-tab], [data-widget]');
      if (item && this.#menuFor(item, { x: e.clientX, y: e.clientY })) e.preventDefault();
    });
    // Drag a tab up into the top section to pin it, or a pinned one out to take it off.
    notch.addEventListener('pointerdown', e => this.#dragTab(e));
    // The wheel over a playing tab sets its volume (issue #115).
    notch.addEventListener('wheel', e => this.#wheel(e), { passive: false });
    // The tick and the end of the fill go when their animations end.
    notch.addEventListener('animationend', e => {
      if (e.animationName === 'vt-island-done' || e.animationName === 'vt-island-away') this.#say(null);
      else if (e.animationName === 'vt-island-fill-end') e.target.closest('.vt-island-body')?.remove();
    });
    // The card stays while the pointer or focus is in it, and folds a moment after both left.
    this.cardEl.addEventListener('pointerenter', () => clearTimeout(this.#cardLeave));
    // Using a card the pointer opened keeps it, like one opened with a click.
    this.cardEl.addEventListener('pointerdown', () => { if (this.#card) this.#card.hover = false; });
    this.cardEl.addEventListener('pointerleave', () => this.#cardLeaveSoon());
    this.cardEl.addEventListener('focusout', e => { if (!this.cardEl.contains(e.relatedTarget)) this.#cardLeaveSoon(); });
    keepTabIn(this.cardEl);
    this.cardEl.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      this.closeCard();
    });
    this.render();
  }

  get state() { return this.#notch.dataset.island ?? 'rest'; }

  // For the pet (pet.mjs), which stands on whichever of the two boxes is on screen.
  get notch() { return this.#notch; }
  get perch() { return this.#card ? this.cardEl : this.#notch; }
  carry(rider) { for (const box of [this.#shape, this.#cardShape]) box.carry(rider); }
  // Its pointer keeps the column or a card open, but does not open them.
  hold(on) {
    if (this.#card) { if (on) clearTimeout(this.#cardLeave); else this.#cardLeaveSoon(); }
    else if (on) clearTimeout(this.#leaveTimer);
    else if (this.#hovered) this.#leave();
  }

  // Someone strokes the pet: nothing opens under it until they are done, however near they come.
  still(on) {
    if (on === this.#still) return;
    this.#still = on;
    if (on) clearTimeout(this.#enterTimer);
    else if (this.#notch.matches(':hover')) this.#enter();
  }

  // A page was bookmarked: shows a star for a moment.
  saved() { this.#say({ kind: 'saved' }); }
  // A picture of it was copied.
  copied() { this.#say({ kind: 'copied' }); }
  // Whether it shows such things at all.
  get tells() { return this.#settings.get('sidebar.notch') !== 'line'; }
  // It was zoomed: shows how far, and a click goes back. Not over what the pointer has open.
  zoomed(percent) { if (!this.hovered || this.state === 'zoom') this.#say({ kind: 'zoom', percent }); }
  // Tabs were opened behind it: shows the last one's icon, and a click goes there.
  opened(ids) {
    if (this.hovered && this.state !== 'opened') return;
    const before = this.#note?.kind === 'opened' ? this.#note.ids : [];
    this.#say({ kind: 'opened', ids: [...before, ...ids] });
  }
  #say(note) { this.#note = note; this.render(); }

  // The downloads were looked at somewhere.
  seen() { this.#fresh = false; clearTimeout(this.#tickOff); this.render(); this.#markDownloads(); }

  // The tick goes by itself a few seconds later (issue #301), counted from when someone can have
  // seen it: with another window in front it waits.
  #tickOn() {
    const doc = this.#notch.ownerDocument;
    this.#fresh = true;
    clearTimeout(this.#tickOff);
    const count = () => { this.#tickOff = setTimeout(() => { if (doc.hasFocus?.() ?? true) this.seen(); else count(); }, TICK_MS); };
    count();
  }

  // True while the pointer is on the island or its card, or just left, and while the keys are there.
  get hovered() { return this.#wanted || !!this.#card; }
  get #wanted() { return this.#hovered || this.#keys.isOpen; }

  get card() { return this.#card?.name ?? null; }

  // The pointer is at the window's edge beside the pill, or left it. The pill sits a little way
  // in, and a pointer thrown at the edge there means the pill. y: its height, or the middle of the pill
  // without a pointer.
  reach(on, y = middleOf(this.#notch).y) {
    if (!on) { this.#leave(); return; }
    this.#pointerY = y;
    this.#enter();
  }

  // Called by the dock for a click on the notch. True when the island used it; otherwise the
  // dock opens the sidebar. A keyboard press (detail 0) always opens the sidebar.
  click(e) {
    // Anywhere on a finished timer dismisses it, and so does the keyboard.
    if (this.state === 'alarm') { this.#tools?.dismissAlarm(); return true; }
    if (!e.detail) return false;
    if (this.state === 'zoom') { this.#actions.resetZoom(); return true; }
    if (this.state === 'opened') {
      this.#note = null;
      this.#tabs.activate(this.#body.querySelector('[data-tab]').dataset.tab);
      return true;
    }
    const item = e.target.closest?.('[data-act]');
    if (!item || !this.#notch.contains(item)) {
      // A click between the icons of the open column is a near miss, not a request for the
      // sidebar (issue #104).
      return this.state === 'peek';
    }
    return this.#press(item);
  }

  // Something in the notch was pressed. False when it is not one of these.
  #press(item) {
    const act = item.dataset.act;
    if (act === 'tab') this.#tabs.activate(item.dataset.tab);
    else if (item.matches(HAS_CARD)) {
      this.#stopDwell();
      // A click on the tab whose card the pointer opened keeps that card.
      if (this.#card?.name === act && this.#card.tab === item.dataset.tab) this.#card.hover = false;
      else this.openCard(act, item.getBoundingClientRect(), { tab: item.dataset.tab });
    }
    else if (act === 'pin') this.#pin(item.dataset.tab, true);
    else if (act === 'new') this.#actions.newTab();
    else if (act === 'bookmarks') this.#actions.openBookmarks(item);
    else if (act === 'widget') {
      // A widget has a card in the notch, or a window of its own.
      const { widget } = item.dataset, open = this.#actions.windows?.[widget];
      if (open) open(item); else this.openCard(widget, item.getBoundingClientRect());
    }
    else return false;
    return true;
  }

  // By key, the focus goes along to what opened. A tab that was pinned stays where the keys are.
  #pressByKey(item) {
    const { act } = item.dataset;
    this.#press(item);
    if (act === 'pin') return;
    if (this.#card) (stopsIn(this.cardEl)[0] ?? this.cardEl).focus({ focusVisible: true });
    else if (act === 'tab') this.#actions.focusPage?.();
    this.#keys.end();
  }

  #wheel(e) {
    const item = e.target.closest?.(HAS_CARD);
    if (!item || !this.#tools || !this.#tabs.canSetVolume) return;
    e.preventDefault();
    const id = item.dataset.tab;
    const volume = this.#tools.setVolume(id, this.#tools.volumeOf(id) + (e.deltaY < 0 ? 0.05 : -0.05));
    if (volume == null) return;
    item.style.setProperty('--vt-vol', String(volume));
    item.title = `Volume ${Math.round(volume * 100)}%`;
    item.classList.add('vt-vol-show');
    clearTimeout(item._volTimer);
    item._volTimer = setTimeout(() => item.classList.remove('vt-vol-show'), 900);
  }

  // The menu of a tab or a widget. at: where it opens. False when there is none for this.
  #menuFor(item, at, returnFocus = null) {
    const { widget } = item.dataset, tab = this.#model.get(item.dataset.tab);
    if (!widget && !tab) return false;
    this.menu ??= new Menu(this.#notch.parentElement);
    if (widget) {
      this.menu.open([{ label: 'Take off the notch', run: () => this.#tools.setWidget(widget, false) }], at.x, at.y, { label: `Actions for ${this.#tools.label(widget)}`, returnFocus });
      return true;
    }
    const uses = usesOf(tab);
    this.menu.open([
      uses.length && this.#tabs.stopSharing ? { label: stopText(uses), run: () => this.#tabs.stopSharing(tab.id) } : null,
      this.#tabs.setNotch ? { label: tab.notch > 0 ? 'Take off the notch' : 'Pin to the notch', run: () => this.#tabs.setNotch(tab.id, !(tab.notch > 0)) } : null,
      { label: 'Close tab', run: () => this.#tabs.close(tab.id) },
    ], at.x, at.y, { label: `Actions for ${tab.title || tab.url}`, returnFocus });
    return true;
  }

  // Opens a widget's card beside the icon it was opened from, grown out of that icon.
  // tab: for a card about a tab, its id. Those need no widget.
  // hover: opened by resting the pointer, so it folds when the pointer leaves.
  openCard(name, from = this.#notch.getBoundingClientRect(), { tab = null, hover = false } = {}) {
    if (!this.#tools || !(this.#tools.widgets.includes(name) || (tab && this.#tools.isTabCard(name)))) return;
    // The card takes over from whatever is on screen: the pill, or the card before it.
    const was = (this.#card ? this.cardEl : this.#notch).getBoundingClientRect();
    const before = this.#card ? this.#card.view.el : this.#body;
    this.#card?.view.dispose?.();
    if (name === 'downloads') this.#fresh = false;
    const view = this.#tools.card(name, { tab, close: () => this.closeCard(), told: action => this.#played.told(tab, action) });
    this.#card = { name, view, tab, hover };
    this.cardEl.dataset.widget = name;
    this.cardEl.setAttribute('aria-label', this.#tools.label(name));
    this.cardEl.replaceChildren(view.el);
    this.cardEl.hidden = false;
    clearTimeout(this.#leaveTimer);
    this.#hovered = false;
    if (before === this.#body) this.#body = null;
    this.render();
    const width = view.width ?? CARD_WIDTH;
    const tall = this.#cardHeight();
    const base = this.cardEl.offsetParent?.getBoundingClientRect().top ?? 0;
    const top = this.#cardTop(from.top + from.height / 2, tall);
    this.cardEl.style.top = `${Math.round(top - base)}px`;
    this.#cardFrom = { middle: from.top + from.height / 2, top };
    this.#alignCard(top - base + tall / 2);
    this.#cardShape.reset();
    this.#cardShape.to({ width, height: tall, y: 0 }, was.width ? { from: { width: was.width, height: was.height, y: was.top - top } } : {});
    this.#fadeOut(before, this.cardEl);
    this.#motion?.animate(view.el, [{ opacity: 0, scale: '0.92', filter: 'blur(6px)' }, { opacity: 1, scale: '1', filter: 'blur(0)' }], { spring: 'snappy', delay: 70, fill: 'backwards' });
    view.focus?.();
    const doc = this.cardEl.ownerDocument;
    if (this.#outside) doc.removeEventListener('pointerdown', this.#outside, true);
    // A press in a popup that hangs from the card is not one beside it.
    this.#outside = e => { if (!this.cardEl.contains(e.target) && !this.#notch.contains(e.target) && !e.target.closest?.('panel, menupopup')) this.closeCard(); };
    doc.addEventListener('pointerdown', this.#outside, true);
  }

  // The pill takes the card's shape back and folds from there, with the card's content fading
  // inside it.
  closeCard() {
    if (!this.#card) return;
    clearTimeout(this.#cardLeave);
    this.cardEl.ownerDocument.removeEventListener('pointerdown', this.#outside, true);
    this.#outside = null;
    const { view } = this.#card;
    const was = this.cardEl.getBoundingClientRect();
    const focused = this.cardEl.contains(this.cardEl.ownerDocument.activeElement);
    view.dispose?.();
    this.#card = null;
    this.cardEl.hidden = true;
    this.cardEl.replaceChildren();
    delete this.cardEl.dataset.widget;
    // The pill counts its way up or down from its place at rest, and may be away from there.
    const pill = this.#notch.getBoundingClientRect(), place = pill.top + pill.height / 2 - (this.#shape.now('y')?.value ?? 0);
    const from = was.width ? { width: was.width, height: was.height, y: was.top + was.height / 2 - place } : {};
    this.render({ from });
    if (focused) this.#notch.focus({ preventScroll: true });   // it could not have it before
    this.#fadeOut(view.el, this.#notch);
  }

  // A list that filled after its card opened stays in the window and beside its icon.
  #settleCard() {
    const { middle, top } = this.#cardFrom;
    const tall = this.#cardHeight();
    const to = this.#cardTop(middle, tall);
    this.#cardShape.to({ height: tall, y: to - top });
    this.#alignCard(to - (this.cardEl.offsetParent?.getBoundingClientRect().top ?? 0) + tall / 2);
  }

  // The background a card draws inside itself lies where the window's is (sidebar.css).
  #alignCard(middle) {
    this.cardEl.style.setProperty('--vt-shift', `calc(${Math.round(middle)}px - var(--vt-notch-at))`);
  }

  // Beside what it was opened from and inside the window; its head is, where not all of it can be.
  #cardTop(middle, tall) { return Math.max(EDGE, Math.min(middle - tall / 2, this.cardEl.ownerDocument.defaultView.innerHeight - tall - EDGE)); }

  #cardHeight() { return Math.ceil(this.#card.view.el.offsetHeight) + CARD_PADDING * 2; }

  // What changed outside: the pill first, then an open card, which may need more room.
  #redraw() {
    this.render();
    if (!this.#card) return;
    this.#card.view.update();
    if (this.#card) this.#settleCard();
  }

  // The column changes shape under the pointer; it gets a moment before it folds.
  #pin(id, on) {
    this.#settleUntil = Date.now() + SETTLE_MS;
    this.#tabs.setNotch(id, on);
  }

  // One place up or down among the pinned tabs.
  #moveBy(id, by) {
    const ids = notchTabs(this.#model.all()).map(t => t.id), to = ids.indexOf(id) + by;
    if (ids.includes(id) && ids[to]) this.#tabs.placeInNotch(id, (by < 0 ? ids[to] : ids[to + 1]) ?? null);
  }

  #dragTab(e) {
    const item = e.target.closest?.('[data-tab]:not([data-act="pin"])');
    if (e.button !== 0 || !item || this.state !== 'peek' || !this.#tabs.setNotch) return;
    const id = item.dataset.tab;
    carryTab({
      press: e, item, notch: this.#notch, body: () => this.#body, motion: this.#moving,
      onLift: () => this.#stopDwell(),
      onDrop: place => {
        this.#settleUntil = Date.now() + SETTLE_MS;
        if (place) this.#tabs.placeInNotch(id, place.before); else this.#tabs.setNotch(id, false);
      },
    });
  }

  // item: what the pointer is on. Only a tab has something to open.
  #dwellOn(item) {
    const key = (this.state === 'peek' && item?.dataset.tab) || null;
    if (key === this.#dwellKey) return;
    this.#stopDwell();
    if (!key) return;
    this.#dwellKey = key;
    this.#dwell = setTimeout(() => {
      this.#dwellKey = null;
      // The column may have redrawn meanwhile: find the icon again.
      const now = [...this.#body.querySelectorAll(HAS_CARD)].find(el => el.dataset.tab === key);
      if (now?.matches(':hover')) this.openCard(now.dataset.act, now.getBoundingClientRect(), { tab: key, hover: true });
    }, DWELL_MS);
  }

  // The pinned tab that the pointer is on, on the resting notch.
  #pinUnder() {
    const pins = [...this.#body?.querySelectorAll('.vt-island-pin') ?? []];
    return pins.find(el => { const { top, bottom } = el.getBoundingClientRect(); return this.#pointerY >= top && this.#pointerY < bottom; })?.dataset.tab;
  }

  // The column opens with what was on the resting notch still under the pointer, so the music
  // or the download it came for is right there (issue #161). held: the pinned tab that was.
  #keepUnder(was, held) {
    const under = held ? `.vt-island-tab[data-tab="${CSS.escape(held)}"]` : this.#states[was]?.under;
    const item = under && this.#body.querySelector(under);
    this.#shift = 0;
    if (!item) return;
    const tall = this.#body.offsetHeight;
    const middle = (item.offsetTop + Math.min(item.offsetHeight, 34) / 2 - tall / 2) * shrinkFor(tall, this.#room);
    const base = this.#notch.offsetParent.getBoundingClientRect().top;
    this.#shift = this.#pointerY - base - this.#notch.offsetTop - middle;
    this.#dwellOn(item);
  }

  #stopDwell() {
    clearTimeout(this.#dwell);
    this.#dwellKey = null;
  }

  #cardLeaveSoon() {
    clearTimeout(this.#cardLeave);
    this.#cardLeave = setTimeout(() => {
      if (this.#actions.panelOpenFrom?.(this.cardEl)) { this.#cardLeaveSoon(); return; }
      // The keyboard, or a field that is typed in, keeps it. A button pressed with the pointer does not.
      if (this.cardEl.matches(':hover') || this.cardEl.querySelector(':focus-visible')) return;
      this.closeCard();
    }, CARD_LEAVE_MS);
  }

  // from: the shape to start from, when the pill takes over from the card.
  render({ from = {} } = {}) {
    clearTimeout(this.#tick);
    const tools = this.#tools;
    const now = tools?.now() ?? Date.now();
    const activity = tools?.activity(now) ?? null;
    const tabs = this.#model.all(), widgets = tools?.widgets ?? [];
    const state = islandState({
      tabs, download: this.#download, note: this.#note, mode: this.#settings.get('sidebar.notch'),
      hovered: this.#wanted && !this.#card, activity, fresh: this.#fresh, widgets,
      // What goes silent stays in a column that is open, or the rest would move under the pointer.
      played: this.#played.among(tabs, { held: this.state === 'peek' && this.#wanted }),
      maxTabs: tabsThatFit(this.#notch.ownerDocument.defaultView?.innerHeight ?? 800, widgets.length),
    });
    state.isPrivate = this.#isPrivate;
    const pinned = notchTabs(tabs);
    // The open column has these too, all of them.
    const shown = state.kind !== 'peek' && this.#settings.get('sidebar.notch') === 'all' && this.#settings.get('notch.pins');
    state.pins = shown ? pinned.slice(0, NOTCH_KEYS) : [];
    state.activeId = tabs.find(t => t.active)?.id ?? null;
    state.news = this.#news.among(pinned);
    // The open column has the tabs themselves, each with its signs.
    const { uses } = inUse(tabs);
    state.lights = state.kind === 'peek' ? [] : uses;
    state.clock = this.#settings.get('sidebar.notch') === 'line' ? null : tools?.clock(now) ?? null;
    state.downloads = this.#downloads;
    if (state.kind !== this.#note?.kind) this.#note = null;   // it is for now or not at all
    // A running tool redraws when what it shows changes, and only then.
    const wait = tools?.next(activity, this.#card?.name ?? null, now) ?? 0;
    if (wait) this.#tick = setTimeout(() => this.#redraw(), wait);
    // A minute that goes by is told to the clocks that are there: they may be on the move just then.
    if (state.clock) for (const el of this.#body?.querySelectorAll('.vt-island-clock') ?? []) tellClock(el, state.clock);
    const view = this.#states[state.kind];
    const title = typeof view.title === 'function' ? view.title(state) : view.title;
    this.#name(uses.length ? `${title.replace(/\.$/, '')}. ${inUseText(uses)}` : title);
    const look = this.#card ? `card|${this.#card.name}` : `${state.kind}|${view.look?.(state) ?? ''}|${state.clock?.face ?? ''}`;
    const lit = state.lights.join(), relit = lit !== this.#lit;
    const pinsLook = state.pins.map(t => [t.id, t.icon || t.url, t.container?.colour, t.id === state.activeId, state.news.has(t.id)]).join('|');
    if (look === this.#look && !relit) {
      if (pinsLook !== this.#pinsLook) { this.#pinsLook = pinsLook; this.#showPins(state); }
      this.#namePins(state);
      return;
    }
    this.#look = look;
    this.#lit = lit;
    this.#pinsLook = pinsLook;
    const was = this.#notch.dataset.island;
    this.#notch.dataset.island = this.#card ? 'card' : state.kind;
    if (this.#card) return;
    if (was !== state.kind || relit || !this.#body) {
      const held = this.#pinUnder();
      this.#show(state, was !== undefined);
      if (state.kind === 'peek' && this.#hovered) this.#keepUnder(was, held); else this.#shift = 0;
    }
    else if (!view.update?.(this.#body, state)) this.#show(state, false);
    this.#namePins(state);
    this.#keys.follow();
    this.#fit({ from });
  }

  // What the notch is just now, for a pointer resting on it and for a screen reader.
  #name(text) {
    if (this.#notch.title === text) return;
    this.#notch.title = text;
    this.#notch.setAttribute('aria-label', text);
  }

  get #downloads() { return { ...this.#download, fresh: this.#fresh }; }
  #markDownloads() {
    const button = this.#body?.querySelector('[data-widget="downloads"]');
    if (button) markDownloads(button, this.#downloads);
  }

  // A new body in place of the old one. arrive: what both have goes to its new place, and the
  // rest of its parts pop in.
  #show(state, arrive) {
    const old = this.#body;
    const places = arrive ? sharedPlaces(old) : null;
    const body = h('div', { class: 'vt-island-body', 'data-kind': state.kind }, lightsPart(state.lights), this.#states[state.kind].parts(state));
    this.#body = body;
    this.#notch.append(body);
    // Finishing a load: the fill runs to the end and fades, then the old body goes.
    const fill = state.kind === 'rest' && old?.querySelector('.vt-island-fill');
    if (fill) fill.classList.add('vt-island-fill-end'); else this.#fadeOut(old, this.#notch);
    if (arrive) popIn(others(body, travel(places, body, this.#motion, this.#springTo(body.offsetHeight))), this.#motion);
  }

  // Only the pinned tabs changed: what stays glides to its new place, as it does in the column.
  #showPins(state) {
    const pins = this.#body?.querySelector('.vt-island-pins');
    if (!pins) return;
    const before = sharedPlaces(this.#body);
    pins.replaceChildren(...pinsPart(state).childNodes);
    const fresh = [];
    for (const [name, { el, x, y }] of sharedPlaces(this.#body)) {
      const from = before.get(name);
      if (!from?.size) fresh.push(el);
      else if (Math.hypot(from.x - x, from.y - y) > 1) this.#motion.animate(el, [{ translate: `${from.x - x}px ${from.y - y}px` }, { translate: '0px 0px' }], { spring: 'island' });
    }
    popIn(fresh, this.#motion);
    this.#fit();
  }

  // Titles change all the time, and nothing is drawn anew for that.
  #namePins({ pins }) {
    for (const el of this.#body?.querySelectorAll('.vt-island-pin') ?? []) {
      const { title, url } = pins.find(t => t.id === el.dataset.tab) ?? {};
      if (el.title !== (title || url)) el.title = title || url || '';
    }
  }

  // Something on its way out, kept in the middle of the shape that replaces it while it fades.
  #fadeOut(el, inside) {
    if (!el) return;
    const body = el.classList.contains('vt-island-body') ? el : h('div', { class: 'vt-island-body', 'data-kind': 'card' }, el);
    body.classList.add('vt-island-leaving');
    body.setAttribute('aria-hidden', 'true');
    const gone = this.#motion?.play(body, [{ opacity: 1, scale: '1', filter: 'blur(0)' }, { opacity: 0, scale: '0.86', filter: 'blur(5px)' }], { spring: 'snappy', speed: 1.8, fill: 'forwards' });
    if (!gone) { body.remove(); return; }
    inside.append(body);
    gone.finished.then(() => body.remove(), () => body.remove());
  }

  // The pill can be measured now and could not before, as when the window has just opened. It
  // takes its size at once, with nothing to grow from.
  refit() {
    this.#shape.reset();
    this.#fit();
  }

  // Growing has a little bounce, folding has none.
  #springTo(height, from = this.#shape.now('height')?.value ?? 0) { return height >= from ? 'island' : 'islandFold'; }

  // The window's height, and what stays free of the column at its ends.
  get #room() {
    return { room: this.#notch.offsetParent?.offsetHeight ?? 0, top: EDGE + (this.#settings.get('notch.pet') === 'none' ? 0 : PET_ROOM), bottom: EDGE };
  }

  // Springs the pill to the size of what it shows.
  #fit({ from = {} } = {}) {
    const body = this.#body;
    if (!body || !measurable(this.#notch)) return;
    const scale = shrinkFor(body.offsetHeight, this.#room);
    body.style.scale = scale < 1 ? scale.toFixed(3) : '';
    const width = body.offsetWidth * scale, height = body.offsetHeight * scale;
    if (!width) return;
    const shift = keepInside(this.#shift, { at: this.#notch.offsetTop, tall: height, ...this.#room });
    this.#notch.style.setProperty('--vt-shift', `${shift}px`);
    this.#shape.to({ width, height, y: shift }, { from, spring: this.#springTo(height, from.height) });
  }

  dispose() {
    for (const u of this.#unsubs) u();
    clearTimeout(this.#enterTimer);
    clearTimeout(this.#leaveTimer);
    clearTimeout(this.#tick);
    clearTimeout(this.#tickOff);
    clearTimeout(this.#cardLeave);
    clearTimeout(this.#dwell);
    this.closeCard();
    this.#keys.dispose();
    clearTimeout(this.#tick);
    this.menu?.dispose?.();
    this.cardEl.remove();
    this.#shape.reset();
    delete this.#notch.dataset.island;
    this.#notch.replaceChildren();
  }
}
