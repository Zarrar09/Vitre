// The notch as an island (issue #85, Round 6). At rest it is a thin black line, and it grows
// only while something is happening: a tab playing sound shows its icon and a level meter,
// the line fills while the current page loads, and a download shows a ring and then a tick.
// Hovering shows the tabs as icons, with what is playing on top: click a tab to go to it,
// the sound to pause it, or anywhere else to open the sidebar.
// Everything follows events. While nothing happens nothing runs: the meter and the fill are
// CSS animations that exist only while they show, and the tick goes when its animation ends.

import { h, icon, letterIcon } from './dom.mjs';

const MAX_PEEK = 12;

// What the island shows. Pure, so it is tested on its own.
export function islandState({ tabs, download = null, mode = 'all', hovered = false }) {
  if (mode === 'line') return { kind: 'rest' };
  const active = tabs.find(t => t.active) ?? null;
  const playing = (active?.audible ? active : tabs.find(t => t.audible)) ?? null;
  if (hovered && mode === 'all') return { kind: 'peek', playing, tabs: peekTabs(tabs, active), activeId: active?.id ?? null };
  if (download?.active > 0) return { kind: 'download', progress: download.progress };
  if (download?.done) return { kind: 'done' };
  if (playing) return { kind: 'playing', playing };
  if (active?.loading) return { kind: 'loading' };
  return { kind: 'rest' };
}

// Pinned tabs first, then the rest in order, at most MAX_PEEK, always with the current one.
function peekTabs(tabs, active) {
  const ordered = [...tabs.filter(t => t.pinned), ...tabs.filter(t => !t.pinned)];
  const shown = ordered.slice(0, MAX_PEEK);
  if (active && !shown.includes(active)) shown[shown.length - 1] = active;
  return shown;
}

const ENTER_MS = 60;
const LEAVE_MS = 320;

export class NotchIsland {
  #notch; #model; #tabs; #settings; #actions;
  #download = null;
  #hovered = false;
  #enterTimer = 0;
  #leaveTimer = 0;
  #key = '';
  #unsubs = [];

  // actions: { openSidebar(), newTab() }
  constructor({ notch, model, tabs, downloads = null, settings, actions }) {
    this.#notch = notch;
    this.#model = model;
    this.#tabs = tabs;
    this.#settings = settings;
    this.#actions = actions;
    this.#unsubs.push(model.on('change', () => this.render()));
    this.#unsubs.push(settings.on('sidebar.notch', () => this.render()));
    if (downloads) this.#unsubs.push(downloads.on('change', d => { this.#download = d; this.render(); }));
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
    this.render();
  }

  get state() { return this.#notch.dataset.island ?? 'rest'; }

  // True while the pointer is on the island or just left it.
  get hovered() { return this.#hovered; }

  // Called by the dock for a click on the notch. True when the island used it; otherwise the
  // dock opens the sidebar. A keyboard press (detail 0) always opens the sidebar.
  click(e) {
    if (!e.detail) return false;
    const item = e.target.closest?.('[data-act]');
    if (!item || !this.#notch.contains(item)) return false;
    const act = item.dataset.act;
    if (act === 'tab') this.#tabs.activate(item.dataset.tab);
    else if (act === 'pause') this.#tabs.pauseMedia?.(item.dataset.tab);
    else if (act === 'new') this.#actions.newTab();
    else return false;
    return true;
  }

  render() {
    const s = islandState({ tabs: this.#model.list(), download: this.#download, mode: this.#settings.get('sidebar.notch'), hovered: this.#hovered });
    const key = this.#keyOf(s);
    if (key === this.#key) return;
    const was = this.#notch.dataset.island ?? 'rest';
    this.#key = key;
    const n = this.#notch;
    n.dataset.island = s.kind;
    n.title = s.kind === 'playing' ? `${s.playing.title || 'A tab'} is playing` : s.kind === 'download' ? 'Downloading' : 'Show tabs';
    const content = this.#content(s);
    // Finishing a load: the fill runs to the end and fades, then removes itself.
    if (was === 'loading' && s.kind === 'rest') {
      const fill = n.querySelector('.vt-island-fill');
      if (fill) { fill.classList.add('vt-island-fill-end'); n.replaceChildren(fill); return; }
    }
    n.replaceChildren(...content);
  }

  #keyOf(s) {
    switch (s.kind) {
      case 'peek': return `peek|${s.activeId}|${s.playing?.id ?? ''}|${s.playing?.icon ?? ''}|${s.tabs.map(t => `${t.id}:${t.icon}`).join(',')}`;
      case 'playing': return `playing|${s.playing.id}|${s.playing.icon}`;
      case 'download': return `download|${s.progress === null ? '' : Math.floor(s.progress * 100)}`;
      default: return s.kind;
    }
  }

  #content(s) {
    switch (s.kind) {
      case 'loading': return [h('span', { class: 'vt-island-fill' })];
      case 'playing': return [this.#tile(s.playing), meter()];
      case 'download': return ring(s.progress);
      case 'done': return [h('span', { class: 'vt-island-tick' }, icon('check'))];
      case 'peek': {
        const items = [];
        if (s.playing) items.push(h('span', { class: 'vt-island-now', 'data-act': 'pause', 'data-tab': s.playing.id, title: `Pause ${s.playing.title || 'the sound'}` }, this.#tile(s.playing), meter()));
        for (const t of s.tabs) {
          items.push(h('span', { class: t.id === s.activeId ? 'vt-island-tab vt-on' : 'vt-island-tab', 'data-act': 'tab', 'data-tab': t.id, title: t.title || t.url },
            h('img', { src: t.icon || letterIcon(t), alt: '', draggable: 'false' })));
        }
        items.push(h('span', { class: 'vt-island-new', 'data-act': 'new', title: 'New tab' }, icon('plus')));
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
    delete this.#notch.dataset.island;
    this.#notch.replaceChildren();
  }
}

function meter() {
  return h('span', { class: 'vt-island-meter' }, h('span'), h('span'), h('span'), h('span'));
}

// A ring for the progress and the percent under it; with no size known, the ring turns.
function ring(progress) {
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
  if (progress !== null) out.push(h('span', { class: 'vt-island-pct', text: `${Math.floor(progress * 100)}%` }));
  return out;
}
