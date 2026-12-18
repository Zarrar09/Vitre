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
import { compactTime } from '../core/notch-tools.mjs';

const MAX_PEEK = 12;
const CELL = 36;          // one row of the hover column, gap included
const ENTER_MS = 60;
const LEAVE_MS = 320;
const CARD_LEAVE_MS = 700;

// What the island shows. Pure, so it is tested on its own.
// activity: a running tool from NotchTools.activity(), or null.
export function islandState({ tabs, download = null, mode = 'all', hovered = false, activity = null, widgets = [], maxTabs = MAX_PEEK }) {
  if (mode === 'line') return { kind: 'rest' };
  const active = tabs.find(t => t.active) ?? null;
  const playing = (active?.audible ? active : tabs.find(t => t.audible)) ?? null;
  if (hovered && mode === 'all') return { kind: 'peek', playing, tabs: peekTabs(tabs, active, maxTabs), activeId: active?.id ?? null, widgets };
  if (download?.active > 0) return { kind: 'download', progress: download.progress };
  if (download?.done) return { kind: 'done' };
  if (activity?.kind === 'alarm') return { kind: 'alarm' };
  if (activity?.kind === 'timer') return { kind: 'timer', remaining: activity.remaining, length: activity.length };
  if (activity?.kind === 'stopwatch') return { kind: 'stopwatch', elapsed: activity.elapsed };
  if (playing) return { kind: 'playing', playing };
  if (active?.loading) return { kind: 'loading' };
  return { kind: 'rest' };
}

// Pinned tabs first, then the rest in order, at most max, always with the current one.
function peekTabs(tabs, active, max = MAX_PEEK) {
  const ordered = [...tabs.filter(t => t.pinned), ...tabs.filter(t => !t.pinned)];
  const shown = ordered.slice(0, Math.max(1, max));
  if (active && !shown.includes(active)) shown[shown.length - 1] = active;
  return shown;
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
  #card = null;          // { name, view } while a widget's card is open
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
    this.#unsubs.push(model.on('change', () => this.render()));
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
      clearTimeout(this.#enterTimer);
      clearTimeout(this.#leaveTimer);
      this.#leaveTimer = setTimeout(() => { this.#hovered = false; this.render(); }, LEAVE_MS);
    };
    notch.addEventListener('pointerenter', enter);
    notch.addEventListener('pointerleave', leave);
    // The tick and the end of the fill go when their animations end.
    notch.addEventListener('animationend', e => {
      if (e.animationName === 'vt-island-done') { this.#download = null; this.render(); }
      else if (e.animationName === 'vt-island-fill-end') e.target.remove();
    });
    // The card stays while the pointer or focus is in it, and folds a moment after both left.
    this.cardEl.addEventListener('pointerenter', () => clearTimeout(this.#cardLeave));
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
    else if (act === 'new') this.#actions.newTab();
    else if (act === 'widget') this.openCard(item.dataset.widget, item.getBoundingClientRect());
    else return false;
    return true;
  }

  // Opens a widget's card beside the icon it was opened from, grown out of that icon.
  openCard(name, from = this.#notch.getBoundingClientRect()) {
    if (!this.#tools?.widgets.includes(name)) return;
    this.#card?.view.dispose?.();
    const view = this.#tools.card(name);
    this.#card = { name, view };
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
    const s = islandState({
      tabs: this.#model.list(), download: this.#download, mode: this.#settings.get('sidebar.notch'),
      hovered: this.#hovered && !this.#card, activity, widgets: tools?.widgets ?? [], maxTabs: this.#maxTabs(tools?.widgets.length ?? 0),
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
      case 'peek': return `peek|${s.activeId}|${s.playing?.id ?? ''}|${s.playing?.icon ?? ''}|${s.tabs.map(t => `${t.id}:${t.icon}`).join(',')}|${s.widgets.join(',')}`;
      case 'playing': return `playing|${s.playing.id}|${s.playing.icon}`;
      case 'download': return `download|${s.progress === null ? '' : Math.floor(s.progress * 100)}`;
      case 'timer': { const c = compactTime(s.remaining, { ceil: true }); return `timer|${c.value}${c.unit}`; }
      case 'stopwatch': { const c = compactTime(s.elapsed); return `stopwatch|${c.value}${c.unit}`; }
      default: return s.kind;
    }
  }

  #content(s) {
    switch (s.kind) {
      case 'loading': return [h('span', { class: 'vt-island-fill' })];
      case 'playing': return [this.#tile(s.playing), meter()];
      case 'download': return ring(s.progress);
      case 'done': return [h('span', { class: 'vt-island-tick' }, icon('check'))];
      case 'alarm': return [h('span', { class: 'vt-island-alarm' }, icon('hourglass'))];
      case 'timer': {
        const c = compactTime(s.remaining, { ceil: true });
        return [...ring(s.length ? s.remaining / s.length : 0, false), h('span', { class: 'vt-island-time' }, h('b', { text: c.value }), h('i', { text: c.unit }))];
      }
      case 'stopwatch': {
        const c = compactTime(s.elapsed);
        return [h('span', { class: 'vt-island-watch' }, icon('timer')), h('span', { class: 'vt-island-time' }, h('b', { text: c.value }), h('i', { text: c.unit }))];
      }
      case 'peek': {
        const items = [];
        if (s.playing) items.push(h('span', { class: 'vt-island-now', 'data-act': 'pause', 'data-tab': s.playing.id, title: `Pause ${s.playing.title || 'the sound'}` }, this.#tile(s.playing), meter()));
        for (const t of s.tabs) {
          items.push(h('span', { class: t.id === s.activeId ? 'vt-island-tab vt-on' : 'vt-island-tab', 'data-act': 'tab', 'data-tab': t.id, title: t.title || t.url },
            h('img', { src: t.icon || letterIcon(t), alt: '', draggable: 'false' })));
        }
        items.push(h('span', { class: 'vt-island-new', 'data-act': 'new', title: 'New tab' }, icon('plus')));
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
    this.closeCard();
    this.cardEl.remove();
    delete this.#notch.dataset.island;
    this.#notch.replaceChildren();
  }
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
