// The notch as an island (issue #85, Round 6). At rest it is a thin black line, and it grows
// only while something is happening: a tab playing sound shows its icon and a level meter,
// the line fills while the current page loads, a download shows a ring and then a tick, and
// a running timer or stopwatch (issue #105) shows its time.
// Hovering shows the tabs as icons, with what is playing on top and the chosen widgets at the
// foot: click a tab to go to it, the sound to pause it, a widget to open its card, or
// anywhere else to open the sidebar.
// Everything follows events. While nothing happens nothing runs: the meter and the fill are
// CSS animations that exist only while they show, the tick goes when its animation ends, and
// a running timer redraws only when the number it shows changes.

import { h, icon, letterIcon } from './dom.mjs';
import { clockText, compactTime } from '../core/notch-tools.mjs';
import { notchSections } from '../core/notch-tabs.mjs';
import { Menu } from './menu.mjs';

const MAX_PEEK = 12;
const CELL = 36;          // one row of the hover column, gap included
const ENTER_MS = 60;
const LEAVE_MS = 320;
const CARD_LEAVE_MS = 700;
const DWELL_MS = 450;    // resting on a playing tab this long opens its controls

// What the island shows. Pure, so it is tested on its own.
// activity: a running tool from NotchTools.activity(), or null.
// played: ids of tabs that played sound and still have the page that did, oldest first, so
// a paused tab keeps its place in the playing section and can be played again (issue #115).
export function islandState({ tabs, download = null, mode = 'all', hovered = false, activity = null, widgets = [], maxTabs = MAX_PEEK, played = [] }) {
  if (mode === 'line') return { kind: 'rest' };
  const active = tabs.find(t => t.active) ?? null;
  // A muted tab is as good as paused: the island shows only what can be heard.
  const audible = tabs.filter(t => t.audible && !t.muted);
  const playing = (audible.includes(active) ? active : audible[audible.length - 1]) ?? null;
  if (hovered && mode === 'all') return { kind: 'peek', ...notchSections(tabs, { active, max: maxTabs, played }), activeId: active?.id ?? null, widgets };
  if (download?.active > 0) return { kind: 'download', progress: download.progress };
  if (download?.done) return { kind: 'done' };
  if (activity?.kind === 'alarm') return { kind: 'alarm' };
  if (activity?.kind === 'timer') return { kind: 'timer', remaining: activity.remaining, length: activity.length };
  if (activity?.kind === 'stopwatch') return { kind: 'stopwatch', elapsed: activity.elapsed };
  if (playing) return { kind: 'playing', playing, count: audible.length };
  if (active?.loading) return { kind: 'loading' };
  return { kind: 'rest' };
}

export class NotchIsland {
  #notch; #model; #tabs; #settings; #actions; #tools; #motion;
  #download = null;
  #hovered = false;
  #enterTimer = 0;
  #leaveTimer = 0;
  #tick = 0;
  #key = '';
  #unsubs = [];
  #card = null;          // { name, view, tab, hover } while a widget's or a tab's card is open
  #dwell = 0;            // the wait before a playing tab under the pointer opens its controls
  #settleUntil = 0;      // after a drop, the column folds no sooner than this
  #dwellTab = null;
  #played = new Map();   // tab id -> the page that played, oldest first
  #cardLeave = 0;
  #outside = null;

  // actions: { newTab() }. tools: a NotchTools, or null for no widgets.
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
    this.#unsubs.push(model.on('change', () => { this.render(); this.#card?.view.update(); }));
    this.#unsubs.push(settings.on('sidebar.notch', () => this.render()));
    if (downloads) this.#unsubs.push(downloads.on('change', d => { this.#download = d; this.render(); }));
    if (tools) this.#unsubs.push(tools.on(() => { this.render(); this.#card?.view.update(); }));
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
    notch.addEventListener('pointerenter', enter);
    notch.addEventListener('pointerleave', leave);
    // Resting on a playing tab opens its controls, as clicking it does (issue #115). Only a
    // pointer that moved there counts: the column growing under a still pointer opens nothing.
    notch.addEventListener('pointermove', e => {
      if (e.movementX || e.movementY) this.#dwellOn(e.target.closest?.('[data-act="media"]'));
    });
    // Right-click a tab's icon to pin it to the notch or take it off, or to close it.
    notch.addEventListener('contextmenu', e => this.#tabMenu(e));
    // Drag a tab up into the top section to pin it, or a pinned one out to take it off.
    notch.addEventListener('pointerdown', e => this.#dragTab(e));
    // The wheel over a playing tab sets its volume (issue #115).
    notch.addEventListener('wheel', e => this.#wheel(e), { passive: false });
    // The tick and the end of the fill go when their animations end.
    notch.addEventListener('animationend', e => {
      if (e.animationName === 'vt-island-done') { this.#download = null; this.render(); }
      else if (e.animationName === 'vt-island-fill-end') e.target.remove();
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

  // True while the pointer is on the island or its card, or just left.
  get hovered() { return this.#hovered || !!this.#card; }

  get card() { return this.#card?.name ?? null; }

  // Called by the dock for a click on the notch. True when the island used it; otherwise the
  // dock opens the sidebar. A keyboard press (detail 0) always opens the sidebar.
  click(e) {
    if (!e.detail) return false;
    const item = e.target.closest?.('[data-act]');
    if (!item || !this.#notch.contains(item)) {
      if (this.state === 'alarm') { this.#tools?.dismissAlarm(); return true; }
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
    else if (act === 'new') this.#actions.newTab();
    else if (act === 'widget') this.openCard(item.dataset.widget, item.getBoundingClientRect());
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
    this.#card?.view.dispose?.();
    const view = this.#tools.card(name, { tab, close: () => this.closeCard() });
    this.#card = { name, view, tab, hover };
    this.cardEl.dataset.widget = name;
    this.cardEl.setAttribute('aria-label', this.#tools.label(name));
    this.cardEl.replaceChildren(view.el);
    this.cardEl.hidden = false;
    const win = this.cardEl.ownerDocument.defaultView;
    const tall = this.cardEl.offsetHeight;
    const base = this.cardEl.offsetParent?.getBoundingClientRect().top ?? 0;
    const top = Math.min(Math.max(8, from.top + from.height / 2 - tall / 2), win.innerHeight - tall - 8);
    this.cardEl.style.top = `${Math.round(top - base)}px`;
    clearTimeout(this.#leaveTimer);
    this.#hovered = false;
    this.render();
    this.#morph(this.cardEl, from, 'snappy');
    view.focus?.();
    const doc = this.cardEl.ownerDocument;
    this.#outside = e => { if (!this.cardEl.contains(e.target) && !this.#notch.contains(e.target)) this.closeCard(); };
    doc.addEventListener('pointerdown', this.#outside, true);
  }

  closeCard() {
    if (!this.#card) return;
    clearTimeout(this.#cardLeave);
    this.cardEl.ownerDocument.removeEventListener('pointerdown', this.#outside, true);
    this.#outside = null;
    this.#card.view.dispose?.();
    this.#card = null;
    this.cardEl.hidden = true;
    this.cardEl.replaceChildren();
    delete this.cardEl.dataset.widget;
    this.render();
  }

  // Dragging in the column (issue #115). Letting a tab go above the middle of the first tab
  // that is not pinned pins it; a pinned tab let go below that, or off the notch, comes off.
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
      const first = [...notch.querySelectorAll('.vt-island-tab:not(.vt-island-pin), .vt-island-new')]
        .find(el => !el.classList.contains('vt-island-lifted'))?.getBoundingClientRect();
      return y < (first ? first.top + first.height / 2 : box.top);
    };
    const move = ev => {
      if (!ghost) {
        if (Math.abs(ev.clientY - startY) < 6) return;
        this.#stopDwell();
        // The tab's icon follows the pointer, above the notch.
        ghost = h('span', { class: 'vt-island-ghost', 'aria-hidden': 'true' }, h('img', { src: item.querySelector('img')?.src ?? '', alt: '' }));
        notch.after(ghost);
        item.classList.add('vt-island-lifted');
        // The column stays open while the tab is carried, even past its edge.
        try { notch.setPointerCapture(ev.pointerId); } catch { /* the pointer is gone */ }
      }
      ghost.style.translate = `${ev.clientX - 15}px ${ev.clientY - 15}px`;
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
      // The click that ends a drag is not a click on the tab.
      const swallow = c => { c.stopPropagation(); c.preventDefault(); };
      notch.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => notch.removeEventListener('click', swallow, { capture: true }), 0);
      if (ev.type !== 'pointerup') return;
      const pin = pinZone(ev.clientX, ev.clientY);
      if (pin === (this.#model.get(id)?.notch > 0)) return;
      // The column changes shape under the pointer; give it a moment before it folds.
      this.#settleUntil = Date.now() + 1200;
      this.#tabs.setNotch(id, pin);
    };
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', finish, true);
    doc.addEventListener('pointercancel', finish, true);
  }

  #dwellOn(item) {
    const tab = item?.dataset.tab ?? null;
    if (tab === this.#dwellTab) return;
    this.#stopDwell();
    if (!tab || (this.#card?.name === 'media' && this.#card.tab === tab)) return;
    this.#dwellTab = tab;
    this.#dwell = setTimeout(() => {
      this.#dwellTab = null;
      // The column may have redrawn meanwhile: find the tab's icon again.
      const now = [...this.#notch.querySelectorAll('[data-act="media"]')].find(el => el.dataset.tab === tab);
      if (now?.matches(':hover')) this.openCard('media', now.getBoundingClientRect(), { tab, hover: true });
    }, DWELL_MS);
  }

  #stopDwell() {
    clearTimeout(this.#dwell);
    this.#dwellTab = null;
  }

  #cardLeaveSoon() {
    clearTimeout(this.#cardLeave);
    this.#cardLeave = setTimeout(() => {
      if (this.cardEl.matches(':hover') || this.cardEl.contains(this.cardEl.ownerDocument.activeElement)) return;
      this.closeCard();
    }, CARD_LEAVE_MS);
  }

  render() {
    clearTimeout(this.#tick);
    const tools = this.#tools;
    const now = tools?.now() ?? Date.now();
    const activity = tools?.activity(now) ?? null;
    const tabs = this.#model.list();
    const s = islandState({
      tabs, download: this.#download, mode: this.#settings.get('sidebar.notch'),
      hovered: this.#hovered && !this.#card, activity, widgets: tools?.widgets ?? [], maxTabs: this.#maxTabs(tools?.widgets.length ?? 0),
      played: this.#trackPlayed(tabs),
    });
    // A running tool redraws when what it shows changes, and only then.
    const wait = tools?.next(activity, this.#card?.name ?? null, now) ?? 0;
    if (wait) this.#tick = setTimeout(() => { this.render(); this.#card?.view.update(); }, wait);
    const key = this.#card ? `card|${this.#card.name}` : this.#keyOf(s);
    if (key === this.#key) return;
    const n = this.#notch;
    const was = n.dataset.island ?? 'rest';
    const from = n.getBoundingClientRect();
    this.#key = key;
    n.dataset.island = this.#card ? 'card' : s.kind;
    n.title = this.#titleOf(s);
    // Finishing a load: the fill runs to the end and fades, then removes itself.
    if (was === 'loading' && s.kind === 'rest') {
      const fill = n.querySelector('.vt-island-fill');
      if (fill) { fill.classList.add('vt-island-fill-end'); n.replaceChildren(fill); return; }
    }
    n.replaceChildren(...this.#content(s));
    if (was !== n.dataset.island && n.dataset.island !== 'card') this.#morph(n, from, 'snappy');
  }

  // Tabs stay in the playing section from their first sound until their page changes or they
  // close, so pausing one does not take it away from its controls.
  #trackPlayed(tabs) {
    const byId = new Map(tabs.map(t => [t.id, t]));
    for (const [id, url] of this.#played) if (byId.get(id)?.url !== url) this.#played.delete(id);
    for (const t of tabs) if (t.audible && !this.#played.has(t.id)) this.#played.set(t.id, t.url);
    return [...this.#played.keys()];
  }

  // Grows an element from the box it had to the one CSS now gives it, with a spring, so the
  // island keeps one continuous shape between states, a height of auto included.
  #morph(el, from, spring) {
    if (!this.#motion || !from.width) return;
    const to = el.getBoundingClientRect();
    if (Math.abs(to.width - from.width) < 1 && Math.abs(to.height - from.height) < 1) return;
    const radius = el.ownerDocument.defaultView.getComputedStyle(el).borderRadius;
    this.#motion.animate(el, [
      { width: `${from.width}px`, height: `${from.height}px`, borderRadius: `${Math.min(from.width, from.height) / 2}px` },
      { width: `${to.width}px`, height: `${to.height}px`, borderRadius: radius },
    ], { spring });
  }

  // How many tabs fit in the hover column beside the other items, in this window.
  #maxTabs(widgets) {
    const tall = this.#notch.ownerDocument.defaultView?.innerHeight ?? 800;
    const others = 2 + (widgets ? widgets + 0.5 : 0);
    return Math.max(3, Math.min(MAX_PEEK, Math.floor((tall - 96) / CELL - others)));
  }

  #titleOf(s) {
    switch (s.kind) {
      case 'playing': return `${s.playing.title || 'A tab'} is playing`;
      case 'download': return 'Downloading';
      case 'timer': return 'Timer running';
      case 'stopwatch': return 'Stopwatch running';
      case 'alarm': return 'Timer done. Click to dismiss.';
      default: return 'Show tabs';
    }
  }

  #keyOf(s) {
    switch (s.kind) {
      case 'peek': {
        const list = ts => ts.map(t => `${t.id}:${t.icon}:${t.audible ? 1 : 0}${t.muted ? 'm' : ''}`).join(',');
        return `peek|${s.activeId}|${list(s.pinned)}|${list(s.tabs)}|${list(s.playing)}|${s.widgets.join(',')}`;
      }
      case 'playing': return `playing|${s.playing.id}|${s.playing.icon}|${s.count}`;
      case 'download': return `download|${s.progress === null ? '' : Math.floor(s.progress * 100)}`;
      case 'timer': return `timer|${islandClock(s.remaining)}`;
      case 'stopwatch': { const c = compactTime(s.elapsed); return `stopwatch|${c.value}${c.unit}`; }
      default: return s.kind;
    }
  }

  #content(s) {
    switch (s.kind) {
      case 'loading': return [h('span', { class: 'vt-island-fill' })];
      case 'playing': return [this.#tile(s.playing), meter(), s.count > 1 ? h('span', { class: 'vt-island-count', text: `+${s.count - 1}` }) : null].filter(Boolean);
      case 'download': return ring(s.progress);
      case 'done': return [h('span', { class: 'vt-island-tick' }, icon('check'))];
      case 'alarm': return [h('span', { class: 'vt-island-alarm' }, icon('hourglass'))];
      case 'timer':
        // The time left, as a clock reads it (4:32), like the island on a phone.
        return [...ring(s.length ? s.remaining / s.length : 0, false), h('span', { class: 'vt-island-time vt-island-clock' }, h('b', { text: islandClock(s.remaining) }))];
      case 'stopwatch': {
        const c = compactTime(s.elapsed);
        return [h('span', { class: 'vt-island-watch' }, icon('timer')), h('span', { class: 'vt-island-time' }, h('b', { text: c.value }), h('i', { text: c.unit }))];
      }
      case 'peek': {
        // Sections (issue #115): tabs pinned to the notch, the other tabs and +, then what
        // plays, then the widgets. A playing tab opens its controls; any other goes to it.
        const items = [];
        const rule = () => h('span', { class: 'vt-island-rule', 'aria-hidden': 'true' });
        const tabItem = (t, cls) => {
          const sound = t.audible || s.playing.includes(t);
          return h('span', {
            class: `${cls}${t.id === s.activeId ? ' vt-on' : ''}`, 'data-act': sound ? 'media' : 'tab', 'data-tab': t.id,
            title: sound ? `${t.title || 'A tab'}: play, pause, skip` : t.title || t.url,
          }, h('img', { src: t.icon || letterIcon(t), alt: '', draggable: 'false' }), t.audible ? h('span', { class: 'vt-island-sound', 'aria-hidden': 'true' }) : null);
        };
        for (const t of s.pinned) items.push(tabItem(t, 'vt-island-tab vt-island-pin'));
        if (s.pinned.length) items.push(rule());
        for (const t of s.tabs) items.push(tabItem(t, 'vt-island-tab'));
        items.push(h('span', { class: 'vt-island-new', 'data-act': 'new', title: 'New tab' }, icon('plus')));
        if (s.playing.length) {
          items.push(rule());
          for (const t of s.playing) {
            const on = t.audible && !t.muted;
            items.push(h('span', { class: on ? 'vt-island-now' : 'vt-island-now vt-paused', 'data-act': 'media', 'data-tab': t.id, title: `${t.title || 'A tab'}: play, pause, skip` },
              this.#tile(t), on ? meter() : h('span', { class: 'vt-island-paused' }, icon('pause'))));
          }
        }
        if (s.widgets.length && this.#tools) {
          items.push(h('span', { class: 'vt-island-rule', 'aria-hidden': 'true' }));
          for (const w of s.widgets) items.push(h('span', { class: 'vt-island-widget', 'data-act': 'widget', 'data-widget': w, title: this.#tools.label(w) }, icon(this.#tools.iconFor(w))));
        }
        // The icons come in one after another, just behind the shape.
        items.forEach((el, i) => el.style.setProperty('--i', String(i)));
        return items;
      }
      default: return [];
    }
  }

  #tile(tab) {
    return h('span', { class: 'vt-island-icon' }, h('img', { src: tab.icon || letterIcon(tab), alt: '', draggable: 'false' }));
  }

  dispose() {
    for (const u of this.#unsubs) u();
    clearTimeout(this.#enterTimer);
    clearTimeout(this.#leaveTimer);
    clearTimeout(this.#tick);
    clearTimeout(this.#cardLeave);
    clearTimeout(this.#dwell);
    this.closeCard();
    this.menu?.dispose?.();
    this.cardEl.remove();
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

function meter() {
  return h('span', { class: 'vt-island-meter' }, h('span'), h('span'), h('span'), h('span'));
}

// A ring for the progress, with the percent under it unless asked not to; with no size
// known, the ring turns.
function ring(progress, percent = true) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', progress === null ? 'vt-island-ring vt-island-spin' : 'vt-island-ring');
  const circle = (cls, dash) => {
    const c = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: 12, cy: 12, r: 10, class: cls })) c.setAttribute(k, v);
    if (dash) c.setAttribute('stroke-dasharray', dash);
    return c;
  };
  const length = 2 * Math.PI * 10;
  const part = progress === null ? 0.25 : progress;
  svg.append(circle('vt-island-track'), circle('vt-island-arc', `${(part * length).toFixed(1)} ${length.toFixed(1)}`));
  const out = [svg];
  if (progress !== null && percent) out.push(h('span', { class: 'vt-island-pct', text: `${Math.floor(progress * 100)}%` }));
  return out;
}
