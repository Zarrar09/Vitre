// The notch as an island (issue #85, Round 6). At rest it is a small black pill a little way
// in from the window's edge, and it grows only while something is happening: a tab playing
// sound shows its icon and a level meter, the pill fills while the current page loads, a
// download shows a ring and then a tick, a page just bookmarked shows a star (issue #117), and
// a running timer or stopwatch (issue #105) shows its time. A finished timer stays until it is dismissed, or clears itself (issue #130).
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

import { h, icon, letterIcon, swallowClick } from './dom.mjs';
import { clockText, compactTime } from '../core/notch-tools.mjs';
import { notchSections } from '../core/notch-tabs.mjs';
import { formatCombo } from '../core/hotkeys.mjs';
import { Menu } from './menu.mjs';
import { SpringBox } from './spring-box.mjs';
import { others, sharedPlaces, travel } from './shared-parts.mjs';
import { keepInside } from '../core/notch-place.mjs';
import { iconTile } from './site-icon.mjs';

const MAX_PEEK = 12;      // tabs in the hover column
const CELL = 42;          // one row of the hover column, gap included
const ENTER_MS = 60;
const LEAVE_MS = 320;
const CARD_LEAVE_MS = 700;
const DWELL_MS = 450;    // resting on a playing tab this long opens its controls
const CARD_WIDTH = 260;   // a widget's card that says no other, and the space around what is in it
const CARD_PADDING = 16;
const PLAYING = '[data-act="media"]';
const EDGE = 8;           // the column stays this far inside the window
const PET_ROOM = 32;      // and leaves this much more above it for the pet

// What the island shows. Pure, so it is tested on its own.
// fresh: a file finished downloading and was not looked at yet.
// activity: a running tool from NotchTools.activity(), or null.
// played: ids of tabs that played sound and still have the page that did, oldest first, so
// a paused tab keeps its place in the playing section and can be played again (issue #115).
export function islandState({ tabs, download = null, saved = false, mode = 'all', hovered = false, activity = null, fresh = false, widgets = [], maxTabs = MAX_PEEK, played = [] }) {
  if (mode === 'line') return { kind: 'rest' };
  const active = tabs.find(t => t.active) ?? null;
  // A muted tab is as good as paused: the island shows only what can be heard.
  const audible = tabs.filter(t => t.audible && !t.muted);
  const playing = (audible.includes(active) ? active : audible[audible.length - 1]) ?? null;
  // Before the column: a finished timer is dismissed with a click, and the column opening under
  // the pointer used to take that click away (issue #130).
  if (activity?.kind === 'alarm') return { kind: 'alarm', length: activity.length ?? 0 };
  if (hovered && mode === 'all') return { kind: 'peek', ...notchSections(tabs, { active, max: maxTabs, played }), activeId: active?.id ?? null, widgets };
  if (saved) return { kind: 'saved' };
  if (download?.active > 0) return { kind: 'download', progress: download.progress };
  if (activity?.kind === 'timer') return { kind: 'timer', remaining: activity.remaining, length: activity.length };
  if (activity?.kind === 'stopwatch') return { kind: 'stopwatch', elapsed: activity.elapsed };
  if (playing) return { kind: 'playing', playing, count: audible.length, fresh };
  if (fresh) return { kind: 'done' };
  if (active?.loading) return { kind: 'loading' };
  return { kind: 'rest' };
}

export class NotchIsland {
  #notch; #model; #tabs; #settings; #actions; #tools; #motion;
  #download = null;
  #fresh = false;        // a file finished and the downloads were not looked at since
  #saved = false;        // a page was just bookmarked while the sidebar was away
  #hovered = false;
  #enterTimer = 0;
  #leaveTimer = 0;
  #tick = 0;
  #key = '';
  #unsubs = [];
  #card = null;          // { name, view, tab, hover } while a widget's or a tab's card is open
  #dwell = 0;            // the wait before a playing tab under the pointer opens its controls
  #settleUntil = 0;      // after a drop, the column folds no sooner than this
  #dwellKey = null;
  #pointerY = 0;
  #shift = 0;            // how far the open column is moved, to keep something under the pointer
  #played = new Map();   // tab id -> the page that played, oldest first
  #cardLeave = 0;
  #outside = null;
  #cardFrom = { middle: 0, top: 0 };   // the height it was opened from, and where it went
  #body = null;          // what the pill shows now
  #shape; #cardShape;    // the springs of the pill and of the card
  #enter; #leave;

  // actions: { newTab(), openBookmarks(from), panelOpenFrom(el) }, the last two
  // optional; panelOpenFrom says whether a popup of the browser's hangs from something in el. tools: a NotchTools, or null for no widgets.
  constructor({ notch, model, tabs, downloads = null, settings, actions, tools = null, motion = null }) {
    this.#notch = notch;
    this.#model = model;
    this.#tabs = tabs;
    this.#settings = settings;
    this.#actions = actions;
    this.#tools = tools;
    this.#motion = motion;
    this.cardEl = h('div', { class: 'vt-island-card', role: 'dialog', hidden: true });
    notch.after(this.cardEl);
    this.#shape = new SpringBox(notch, motion);
    this.#cardShape = new SpringBox(this.cardEl, motion);
    this.#unsubs.push(model.on('change', () => this.#redraw()));
    this.#unsubs.push(settings.on('sidebar.notch', () => this.render()));
    for (const key of ['sidebar.notchSize', 'notch.thickness', 'notch.place', 'notch.pet']) this.#unsubs.push(settings.on(key, () => this.#fit()));
    const win = notch.ownerDocument.defaultView, onResize = () => this.#fit();
    win?.addEventListener?.('resize', onResize);
    this.#unsubs.push(() => win?.removeEventListener?.('resize', onResize));
    if (downloads) this.#unsubs.push(downloads.on('change', d => {
      this.#download = d;
      if (d.done && this.#card?.name !== 'downloads') this.#fresh = true;
      if (d.active) this.#fresh = false;   // the ring has it now
      this.render();
      this.#markDownloads();
    }));
    if (tools) this.#unsubs.push(tools.on(() => this.#redraw()));
    // A short wait before growing, so a pointer passing by does not open it, and a longer
    // one before shrinking, so slipping off the edge while reaching for + keeps it (#104).
    const enter = () => {
      clearTimeout(this.#leaveTimer);
      if (this.#hovered) return;
      clearTimeout(this.#enterTimer);
      this.#enterTimer = setTimeout(() => { this.#hovered = true; this.render(); }, ENTER_MS);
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
    // Resting on a playing tab opens its controls, as a click does (issue #115). Only a pointer
    // that moved there counts, or one that was on it before the column grew (#keepUnder). The
    // widgets wait for a click: the pointer often passes them on its way (issue #172).
    notch.addEventListener('pointermove', e => {
      this.#pointerY = e.clientY;
      if (e.movementX || e.movementY) this.#dwellOn(e.target.closest?.(PLAYING));
    });
    // Right-click a tab's icon to pin it to the notch or take it off, or to close it, and a
    // widget's to take that off.
    notch.addEventListener('contextmenu', e => this.#tabMenu(e));
    // Drag a tab up into the top section to pin it, or a pinned one out to take it off.
    notch.addEventListener('pointerdown', e => this.#dragTab(e));
    // The wheel over a playing tab sets its volume (issue #115).
    notch.addEventListener('wheel', e => this.#wheel(e), { passive: false });
    // The tick and the end of the fill go when their animations end.
    notch.addEventListener('animationend', e => {
      if (e.animationName === 'vt-island-done') {
        this.#saved = false;
        this.render();
      }
      else if (e.animationName === 'vt-island-fill-end') e.target.closest('.vt-island-body')?.remove();
    });
    // The card stays while the pointer or focus is in it, and folds a moment after both left.
    this.cardEl.addEventListener('pointerenter', () => clearTimeout(this.#cardLeave));
    // Using a card the pointer opened keeps it, like one opened with a click.
    this.cardEl.addEventListener('pointerdown', () => { if (this.#card) this.#card.hover = false; });
    this.cardEl.addEventListener('pointerleave', () => this.#cardLeaveSoon());
    this.cardEl.addEventListener('focusout', e => { if (!this.cardEl.contains(e.relatedTarget)) this.#cardLeaveSoon(); });
    this.cardEl.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      this.closeCard();
      notch.focus();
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

  // A page was bookmarked: shows a star for a moment.
  saved() { this.#saved = true; this.render(); }

  // The downloads were looked at somewhere.
  seen() { this.#fresh = false; this.render(); this.#markDownloads(); }

  // True while the pointer is on the island or its card, or just left.
  get hovered() { return this.#hovered || !!this.#card; }

  get card() { return this.#card?.name ?? null; }

  // The pointer is at the window's edge beside the pill, or left it. The pill sits a little way
  // in, and a pointer thrown at the edge there means the pill.
  reach(on) { if (on) this.#enter(); else this.#leave(); }

  // Called by the dock for a click on the notch. True when the island used it; otherwise the
  // dock opens the sidebar. A keyboard press (detail 0) always opens the sidebar.
  click(e) {
    // Anywhere on a finished timer dismisses it, and so does the keyboard.
    if (this.state === 'alarm') { this.#tools?.dismissAlarm(); return true; }
    if (!e.detail) return false;
    const item = e.target.closest?.('[data-act]');
    if (!item || !this.#notch.contains(item)) {
      // A click between the icons of the open column is a near miss, not a request for the
      // sidebar (issue #104).
      return this.state === 'peek';
    }
    const act = item.dataset.act;
    if (act === 'tab') this.#tabs.activate(item.dataset.tab);
    else if (act === 'pause') this.#tabs.pauseMedia?.(item.dataset.tab);
    else if (act === 'media') {
      this.#stopDwell();
      // A click on the tab whose card the pointer opened keeps that card.
      if (this.#card?.name === 'media' && this.#card.tab === item.dataset.tab) this.#card.hover = false;
      else this.openCard('media', item.getBoundingClientRect(), { tab: item.dataset.tab });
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

  #wheel(e) {
    const item = e.target.closest?.('[data-act="media"]');
    if (!item || !this.#tools || !this.#tabs.canSetVolume) return;
    e.preventDefault();
    const id = item.dataset.tab;
    const v = this.#tools.setVolume(id, this.#tools.volumeOf(id) + (e.deltaY < 0 ? 0.05 : -0.05));
    if (v == null) return;
    item.style.setProperty('--vt-vol', String(v));
    item.title = `Volume ${Math.round(v * 100)}%`;
    item.classList.add('vt-vol-show');
    clearTimeout(item._volTimer);
    item._volTimer = setTimeout(() => item.classList.remove('vt-vol-show'), 900);
  }

  #tabMenu(e) {
    const widget = e.target.closest?.('[data-widget]')?.dataset.widget;
    if (widget && this.#notch.contains(e.target)) {
      e.preventDefault();
      this.menu ??= new Menu(this.#notch.parentElement);
      this.menu.open([{ label: 'Take off the notch', run: () => this.#tools.setWidget(widget, false) }], e.clientX, e.clientY, { label: `Actions for ${this.#tools.label(widget)}` });
      return;
    }
    const item = e.target.closest?.('[data-tab]');
    const tab = item && this.#model.get(item.dataset.tab);
    if (!tab) return;
    e.preventDefault();
    this.menu ??= new Menu(this.#notch.parentElement);
    this.menu.open([
      this.#tabs.setNotch ? { label: tab.notch > 0 ? 'Take off the notch' : 'Pin to the notch', run: () => this.#tabs.setNotch(tab.id, !(tab.notch > 0)) } : null,
      { label: 'Close tab', run: () => this.#tabs.close(tab.id) },
    ], e.clientX, e.clientY, { label: `Actions for ${tab.title || tab.url}` });
  }

  // Opens a widget's card beside the icon it was opened from, grown out of that icon.
  // tab: for media, the tab whose controls to show; any playing tab has them, so the media
  // widget need not be on for that.
  // hover: opened by resting the pointer, so it folds when the pointer leaves.
  openCard(name, from = this.#notch.getBoundingClientRect(), { tab = null, hover = false } = {}) {
    if (!this.#tools || !(this.#tools.widgets.includes(name) || (name === 'media' && tab))) return;
    // The card takes over from whatever is on screen: the pill, or the card before it.
    const was = (this.#card ? this.cardEl : this.#notch).getBoundingClientRect();
    const before = this.#card ? this.#card.view.el : this.#body;
    this.#card?.view.dispose?.();
    if (name === 'downloads') this.#fresh = false;
    const view = this.#tools.card(name, { tab, close: () => this.closeCard() });
    this.#card = { name, view, tab, hover };
    this.cardEl.dataset.widget = name;
    this.cardEl.setAttribute('aria-label', this.#tools.label(name));
    this.cardEl.replaceChildren(view.el);
    this.cardEl.hidden = false;
    clearTimeout(this.#leaveTimer);
    this.#hovered = false;
    if (before === this.#body) this.#body = null;
    this.render();
    const win = this.cardEl.ownerDocument.defaultView;
    const width = view.width ?? CARD_WIDTH;
    const tall = this.#cardHeight();
    const base = this.cardEl.offsetParent?.getBoundingClientRect().top ?? 0;
    const top = Math.min(Math.max(8, from.top + from.height / 2 - tall / 2), win.innerHeight - tall - 8);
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
    view.dispose?.();
    this.#card = null;
    this.cardEl.hidden = true;
    this.cardEl.replaceChildren();
    delete this.cardEl.dataset.widget;
    const mid = this.#notch.getBoundingClientRect();
    const from = was.width ? { width: was.width, height: was.height, y: was.top + was.height / 2 - (mid.top + mid.height / 2) } : {};
    this.render({ from });
    this.#fadeOut(view.el, this.#notch);
  }

  // A list that filled after its card opened stays in the window and beside its icon.
  #settleCard() {
    const { middle, top } = this.#cardFrom;
    const tall = this.#cardHeight();
    const to = Math.min(Math.max(8, middle - tall / 2), this.cardEl.ownerDocument.defaultView.innerHeight - tall - 8);
    this.#cardShape.to({ height: tall, y: to - top });
    this.#alignCard(to - (this.cardEl.offsetParent?.getBoundingClientRect().top ?? 0) + tall / 2);
  }

  // The background a card draws inside itself lies where the window's is (sidebar.css).
  #alignCard(middle) {
    this.cardEl.style.setProperty('--vt-shift', `calc(${Math.round(middle)}px - var(--vt-notch-at))`);
  }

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
    this.#settleUntil = Date.now() + 1200;
    this.#tabs.setNotch(id, on);
  }

  // Dragging in the column (issue #115). Letting a playing tab go above the middle of what comes
  // after the pinned ones pins it; a pinned tab let go below that, or off the notch, comes off.
  #dragTab(e) {
    const item = e.target.closest?.('[data-tab]');
    if (e.button !== 0 || !item || this.state !== 'peek' || !this.#tabs.setNotch) return;
    const notch = this.#notch;
    const id = item.dataset.tab;
    const doc = notch.ownerDocument;
    const startY = e.clientY;
    let ghost = null;
    const pinZone = (x, y) => {
      const box = notch.getBoundingClientRect();
      if (x > box.right + 24 || x < box.left - 24) return false;
      const first = this.#body.querySelector('.vt-island-new')?.getBoundingClientRect();
      return y < (first ? first.top + first.height / 2 : box.top);
    };
    const move = ev => {
      if (!ghost) {
        if (Math.abs(ev.clientY - startY) < 6) return;
        this.#stopDwell();
        // The tab's icon follows the pointer, above the notch.
        ghost = h('span', { class: 'vt-island-ghost', 'aria-hidden': 'true' }, item.querySelector('.vt-tile')?.cloneNode(true));
        notch.after(ghost);
        item.classList.add('vt-island-lifted');
        // The column stays open while the tab is carried, even past its edge.
        try { notch.setPointerCapture(ev.pointerId); } catch { /* the pointer is gone */ }
      }
      ghost.style.translate = `${ev.clientX - 17}px ${ev.clientY - 17}px`;
      notch.toggleAttribute('data-drop-pin', pinZone(ev.clientX, ev.clientY));
    };
    const finish = ev => {
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerup', finish, true);
      doc.removeEventListener('pointercancel', finish, true);
      if (!ghost) return;
      ghost.remove();
      item.classList.remove('vt-island-lifted');
      notch.removeAttribute('data-drop-pin');
      swallowClick(notch);
      if (ev.type !== 'pointerup') return;
      const pin = pinZone(ev.clientX, ev.clientY);
      if (pin === (this.#model.get(id)?.notch > 0)) return;
      this.#pin(id, pin);
    };
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', finish, true);
    doc.addEventListener('pointercancel', finish, true);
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
      const now = [...this.#body.querySelectorAll(PLAYING)].find(el => el.dataset.tab === key);
      if (now?.matches(':hover')) this.openCard('media', now.getBoundingClientRect(), { tab: key, hover: true });
    }, DWELL_MS);
  }

  // The column opens with what was on the resting notch still under the pointer, so the music
  // or the download it came for is right there (issue #161).
  #keepUnder(was) {
    const find = { playing: '.vt-island-now, [data-act="media"]', download: '[data-widget="downloads"]', done: '[data-widget="downloads"]' }[was];
    const item = find && this.#body.querySelector(find);
    this.#shift = 0;
    if (!item) return;
    const tall = this.#body.offsetHeight;
    const middle = item.offsetTop + Math.min(item.offsetHeight, 34) / 2 - tall / 2;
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
      if (this.cardEl.matches(':hover') || this.cardEl.contains(this.cardEl.ownerDocument.activeElement)) return;
      this.closeCard();
    }, CARD_LEAVE_MS);
  }

  // from: the shape to start from, when the pill takes over from the card.
  render({ from = {} } = {}) {
    clearTimeout(this.#tick);
    const tools = this.#tools;
    const now = tools?.now() ?? Date.now();
    const activity = tools?.activity(now) ?? null;
    const tabs = this.#model.all();
    const s = islandState({
      tabs, download: this.#download, saved: this.#saved, mode: this.#settings.get('sidebar.notch'),
      hovered: this.#hovered && !this.#card, activity, fresh: this.#fresh, widgets: tools?.widgets ?? [], maxTabs: this.#maxTabs(tools?.widgets.length ?? 0),
      played: this.#trackPlayed(tabs),
    });
    if (s.kind !== 'saved') this.#saved = false;   // it is for now or not at all
    // A running tool redraws when what it shows changes, and only then.
    const wait = tools?.next(activity, this.#card?.name ?? null, now) ?? 0;
    if (wait) this.#tick = setTimeout(() => this.#redraw(), wait);
    s.clock = this.#settings.get('sidebar.notch') === 'line' ? null : tools?.clock(now) ?? null;
    // A minute that goes by is new text and nothing else: the clock may be on the move just then.
    if (s.clock) tellTime(this.#body, s.clock);
    const key = this.#card ? `card|${this.#card.name}` : `${this.#keyOf(s)}|${s.clock ? 'clock' : ''}`;
    if (key === this.#key) return;
    const n = this.#notch;
    const was = n.dataset.island;
    this.#key = key;
    n.dataset.island = this.#card ? 'card' : s.kind;
    n.title = this.#titleOf(s);
    n.setAttribute('aria-label', n.title);
    if (this.#card) return;
    if (was !== s.kind || !this.#body) {
      this.#show(s, was !== undefined);
      if (s.kind === 'peek') this.#keepUnder(was); else this.#shift = 0;
    }
    else if (s.kind === 'peek') this.#rebuild(s);
    else if (!retime(this.#body, s)) this.#show(s, false);
    this.#fit({ from });
  }

  // A new body in place of the old one. arrive: what both have goes to its new place, and the
  // rest of its parts pop in.
  #show(s, arrive) {
    const old = this.#body;
    const places = sharedPlaces(old);
    const body = h('div', { class: 'vt-island-body', 'data-kind': s.kind }, this.#content(s));
    this.#body = body;
    this.#notch.append(body);
    // Finishing a load: the fill runs to the end and fades, then the old body goes.
    const fill = s.kind === 'rest' && old?.querySelector('.vt-island-fill');
    if (fill) fill.classList.add('vt-island-fill-end'); else this.#fadeOut(old, this.#notch);
    if (arrive) this.#popIn(others(body, travel(places, body, this.#motion, this.#springTo(body.offsetHeight))));
  }

  // The open column after a change in the tabs: what is the same stays the same element, what
  // moved glides to its new place and only what is new pops in.
  #rebuild(s) {
    const body = this.#body;
    const old = new Map([...body.children].map(el => [el._key, { el, top: el.offsetTop }]));
    const fresh = [];
    const next = this.#content(s).map(el => {
      const was = old.get(el._key);
      if (!was) { fresh.push(el); return el; }
      return was.el._look === el._look ? was.el : el;
    });
    const tall = body.offsetHeight;
    body.replaceChildren(...next);
    const shift = (body.offsetHeight - tall) / 2;
    for (const el of next) {
      const was = old.get(el._key);
      const by = was ? was.top + shift - el.offsetTop : 0;
      if (Math.abs(by) > 1) this.#motion?.animate(el, [{ translate: `0px ${by}px` }, { translate: '0px 0px' }], { spring: 'island' });
    }
    this.#popIn(fresh);
  }

  // Small parts arrive from the middle outward, just behind the shape that uncovers them.
  #popIn(parts) {
    const mid = (parts.length - 1) / 2;
    parts.forEach((el, i) => this.#motion?.animate(el,
      [{ opacity: 0, scale: '0.5', filter: 'blur(5px)' }, { opacity: 1, scale: '1', filter: 'blur(0)' }],
      { spring: 'pop', delay: 30 + Math.abs(i - mid) * 20, fill: 'backwards' }));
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

  // Springs the pill to the size of what it shows.
  #fit({ from = {} } = {}) {
    const body = this.#body;
    if (!body) return;
    const width = body.offsetWidth, height = body.offsetHeight;
    if (!width) return;
    const shift = keepInside(this.#shift, {
      at: this.#notch.offsetTop, tall: height, room: this.#notch.offsetParent?.offsetHeight ?? height,
      top: EDGE + (this.#settings.get('notch.pet') === 'none' ? 0 : PET_ROOM), bottom: EDGE,
    });
    this.#notch.style.setProperty('--vt-shift', `${shift}px`);
    this.#shape.to({ width, height, y: shift }, { from, spring: this.#springTo(height, from.height) });
  }

  // Tabs stay in the playing section from their first sound until their page changes or they
  // close, so pausing one does not take it away from its controls.
  #trackPlayed(tabs) {
    const byId = new Map(tabs.map(t => [t.id, t]));
    for (const [id, url] of this.#played) if (byId.get(id)?.url !== url) this.#played.delete(id);
    for (const t of tabs) if (t.audible && !this.#played.has(t.id)) this.#played.set(t.id, t.url);
    return [...this.#played.keys()];
  }

  // How many tabs fit in the hover column beside the other items, in this window.
  #maxTabs(widgets) {
    const tall = this.#notch.ownerDocument.defaultView?.innerHeight ?? 800;
    const others = 3 + (widgets ? widgets + 0.5 : 0);
    return Math.max(3, Math.min(MAX_PEEK, Math.floor((tall - 96) / CELL - others)));
  }

  #titleOf(s) {
    switch (s.kind) {
      case 'playing': return `${s.playing.title || 'A tab'} is playing`;
      case 'download': return 'Downloading';
      case 'done': return 'Downloaded';
      case 'timer': return 'Timer running';
      case 'stopwatch': return 'Stopwatch running';
      case 'saved': return 'Bookmarked';
      case 'alarm': return 'Time is up. Click to dismiss.';
      case 'peek': return 'Pinned tabs';
      default: return 'Show tabs';
    }
  }

  #keyOf(s) {
    switch (s.kind) {
      case 'peek': {
        const list = ts => ts.map(t => `${t.id}:${t.icon}:${t.audible ? 1 : 0}${t.muted ? 'm' : ''}`).join(',');
        return `peek|${s.activeId}|${list(s.pinned)}|${s.pinnable?.id ?? ''}|${list(s.playing)}|${s.widgets.join(',')}`;
      }
      case 'playing': return `playing|${s.playing.id}|${s.playing.icon}|${s.count}|${s.fresh ? 1 : 0}`;
      case 'download': return `download|${s.progress === null ? '' : Math.floor(s.progress * 100)}`;
      case 'timer': return `timer|${islandClock(s.remaining)}`;
      case 'stopwatch': { const c = compactTime(s.elapsed); return `stopwatch|${c.value}${c.unit}`; }
      default: return s.kind;
    }
  }

  #content(s) {
    switch (s.kind) {
      case 'rest': return [h('span', { class: 'vt-island-lens' }), clockEl(s.clock)].filter(Boolean);
      case 'loading': return [h('span', { class: 'vt-island-fill' }), clockEl(s.clock)].filter(Boolean);
      // The tile and the meter are the tab's controls here too: a click opens them and the wheel
      // sets the volume.
      case 'playing': return [s.fresh ? downloaded() : null,
        h('span', { class: 'vt-island-now', 'data-act': 'media', 'data-tab': s.playing.id }, ...playingTile(s.playing), s.count > 1 ? h('span', { class: 'vt-island-count', text: `+${s.count - 1}` }) : null),
        clockEl(s.clock)].filter(Boolean);
      case 'download': return [downloading(s.progress), clockEl(s.clock)].filter(Boolean);
      case 'done': return [downloaded(), clockEl(s.clock)].filter(Boolean);
      case 'saved': return [h('span', { class: 'vt-island-tick' }, icon('starFilled'))];
      case 'alarm': return [
        h('span', { class: 'vt-island-bell' }, icon('hourglass')),
        h('span', { class: 'vt-island-time', text: '0:00' }),
        h('span', { class: 'vt-island-dismiss' }, icon('close')),
      ];
      // The time left, as a clock reads it (4:32), like the island on a phone.
      case 'timer': return ring(s.length ? s.remaining / s.length : 0, icon('hourglass'), islandClock(s.remaining));
      case 'stopwatch': {
        const c = compactTime(s.elapsed);
        return [h('span', { class: 'vt-island-watch' }, icon('timer')), h('span', { class: 'vt-island-time', text: `${c.value}${c.unit}` })];
      }
      case 'peek': return this.#column(s);
      default: return [];
    }
  }

  // The downloads button: the ring while something downloads, and the green tick for a finished
  // file that was not looked at yet. Set on the button that is there, so the ring runs on.
  #markDownloads(el = this.#body?.querySelector('[data-widget="downloads"]')) {
    if (!el) return;
    const { active = 0, progress = null } = this.#download ?? {};
    const kind = active > 0 ? (progress === null ? 'unknown' : 'busy') : this.#fresh ? 'fresh' : 'none';
    if (kind === 'busy' && el.dataset.download === kind) { sweep(el, progress); return; }
    if (el.dataset.download === kind) return;
    el.dataset.download = kind;
    el.replaceChildren(kind === 'none' ? icon('download') : kind === 'fresh' ? downloaded() : downloading(progress));
  }

  // Sections (issue #115): tabs pinned to the notch with a slot for the current one, + and
  // bookmarks, then what plays, then the widgets. A playing tab opens its controls; any other
  // goes to it. Every part has a key, which says what it is, and a look, which says whether it
  // would be drawn the same again.
  #column(s) {
    const items = [];
    const add = (key, look, el) => { el._key = key; el._look = look; items.push(el); };
    const rule = name => add(`rule:${name}`, '', h('span', { class: 'vt-island-rule', 'aria-hidden': 'true' }));
    for (const t of s.pinned) {
      const title = t.audible ? `${t.title || 'A tab'}: play, pause, skip` : t.title || t.url;
      const on = t.id === s.activeId;
      const src = t.icon || letterIcon(t);
      add(`tab:${t.id}`, [on, t.audible, title, src].join('|'), h('span', {
        class: `vt-island-tab${on ? ' vt-on' : ''}`, 'data-act': t.audible ? 'media' : 'tab', 'data-tab': t.id, title,
      }, iconTile(src), t.audible ? h('span', { class: 'vt-island-sound', 'aria-hidden': 'true' }) : null));
    }
    if (s.pinnable && this.#tabs.setNotch) {
      // An empty place for the tab in front; with nothing pinned yet it says what it is for.
      const first = !s.pinned.length;
      const combo = formatCombo(this.#settings.get('hotkeys.notchPin'));
      add('slot', [s.pinnable.id, first].join('|'), h('span', { class: 'vt-island-slot', 'data-act': 'pin', 'data-tab': s.pinnable.id, title: `Pin this tab here${combo ? ` (${combo})` : ''}` },
        h('span', { class: 'vt-island-place' }, icon('pin')), first ? h('span', { class: 'vt-island-hint', text: 'Pin tab' }) : null));
    }
    if (items.length) rule('pins');
    add('new', '', h('span', { class: 'vt-island-new', 'data-act': 'new', title: 'New tab' }, icon('plus')));
    if (this.#actions.openBookmarks) add('bookmarks', '', h('span', { class: 'vt-island-new', 'data-act': 'bookmarks', title: 'Bookmarks' }, icon('bookmark')));
    if (s.playing.length) rule('playing');
    for (const t of s.playing) {
      const on = t.audible && !t.muted;
      const title = `${t.title || 'A tab'}: play, pause, skip`;
      add(`now:${t.id}`, [on, t.icon || t.url, title].join('|'), h('span', { class: on ? 'vt-island-now' : 'vt-island-now vt-paused', 'data-act': 'media', 'data-tab': t.id, title },
        ...playingTile(t, on ? meter() : h('span', { class: 'vt-island-paused' }, icon('pause')))));
    }
    if (s.widgets.length && this.#tools) {
      rule('widgets');
      // The clock is the time itself, at the foot, in place of an icon.
      const face = s.widgets.includes('clock') ? s.clock : null;
      for (const w of s.widgets) if (w !== 'clock') add(`widget:${w}`, '', h('span', { class: 'vt-island-widget', 'data-act': 'widget', 'data-widget': w, title: this.#tools.label(w) }, icon(this.#tools.iconFor(w))));
      if (face) add('widget:clock', '', h('span', { class: 'vt-island-clockbtn', 'data-act': 'widget', 'data-widget': 'clock', title: 'Clock' }, clockEl(face)));
      this.#markDownloads(items.find(el => el.dataset.widget === 'downloads'));
    }
    return items;
  }

  dispose() {
    for (const u of this.#unsubs) u();
    clearTimeout(this.#enterTimer);
    clearTimeout(this.#leaveTimer);
    clearTimeout(this.#tick);
    clearTimeout(this.#cardLeave);
    clearTimeout(this.#dwell);
    this.closeCard();
    clearTimeout(this.#tick);
    this.menu?.dispose?.();
    this.cardEl.remove();
    this.#shape.reset();
    delete this.#notch.dataset.island;
    this.#notch.replaceChildren();
  }
}

// The time left on the resting island: m:ss, or h:mm past an hour.
export function islandClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  if (total >= 3600) { const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60); return `${h}:${String(m).padStart(2, '0')}h`; }
  return clockText(ms, { ceil: true });
}

// A playing tab's icon and what sits under it.
function playingTile(tab, under = meter()) {
  const tile = iconTile(tab.icon || letterIcon(tab));
  tile.dataset.shared = `playing:${tab.id}`;
  return [tile, under];
}

function meter() {
  return h('span', { class: 'vt-island-meter' }, h('span'), h('span'), h('span'), h('span'));
}

const RING = 2 * Math.PI * 15;
const arc = part => `${(Math.max(0, Math.min(1, part)) * RING).toFixed(1)} ${RING.toFixed(1)}`;

// A ring for the progress around a glyph, with a short text under it; with no size known, the
// ring turns.
function ring(progress, glyph, text) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 34 34');
  svg.setAttribute('class', progress === null ? 'vt-island-ring vt-island-spin' : 'vt-island-ring');
  const circle = (cls, dash) => {
    const c = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: 17, cy: 17, r: 15, class: cls })) c.setAttribute(k, v);
    if (dash) c.setAttribute('stroke-dasharray', dash);
    return c;
  };
  svg.append(circle('vt-island-track'), circle('vt-island-arc', arc(progress ?? 0.25)));
  const out = [h('span', { class: 'vt-island-dial' }, svg, glyph)];
  if (text) out.push(h('span', { class: 'vt-island-time', text }));
  return out;
}

// The time, hours over minutes.
function clockEl(face) {
  return face && h('span', { class: 'vt-island-clock', 'data-shared': 'clock' }, h('span', { text: face.hour }), h('span', { text: face.minute }));
}

// Sets the clocks of a body to a time, in the elements they have.
function tellTime(body, { hour, minute }) {
  for (const { children: [hours, minutes] } of body?.querySelectorAll('.vt-island-clock') ?? []) {
    if (hours.textContent !== hour) hours.textContent = hour;
    if (minutes.textContent !== minute) minutes.textContent = minute;
  }
}

// A download as a phone shows one: a blue ring around how much is done, then a green one
// around a tick (issue #161).
function downloading(progress) {
  const [dial] = ring(progress, progress === null ? icon('download') : h('span', { class: 'vt-island-part', text: percent(progress) }), '');
  dial.classList.add('vt-island-load');
  return dial;
}

function downloaded() {
  const [dial] = ring(1, icon('check'), '');
  dial.classList.add('vt-island-load', 'vt-island-loaded');
  return dial;
}

const percent = part => String(Math.min(99, Math.floor(part * 100)));

function sweep(el, part) {
  const text = el.querySelector('.vt-island-part');
  if (!text) return false;
  text.textContent = percent(part);
  el.querySelector('.vt-island-arc').setAttribute('stroke-dasharray', arc(part));
  return true;
}

// The same kind of body with new numbers: only the text and the ring change, so the ring
// sweeps on instead of being drawn again. False when this kind has no such parts.
function retime(body, s) {
  if (s.kind === 'download') return s.progress !== null && sweep(body, s.progress);
  const time = body.querySelector('.vt-island-time');
  const part = s.kind === 'timer' ? (s.length ? s.remaining / s.length : 0) : undefined;
  if (!time || !['timer', 'stopwatch'].includes(s.kind)) return false;
  if (s.kind === 'stopwatch') { const c = compactTime(s.elapsed); time.textContent = `${c.value}${c.unit}`; }
  else time.textContent = islandClock(s.remaining);
  if (part !== undefined) body.querySelector('.vt-island-arc')?.setAttribute('stroke-dasharray', arc(part));
  return true;
}
