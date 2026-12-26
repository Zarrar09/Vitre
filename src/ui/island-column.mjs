// The notch open: a column of the tabs pinned to it, what is in use, what plays and the chosen widgets. It is one
// of the notch's states, with the same parts as the others (island-states.mjs).

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { formatCombo } from '../core/hotkeys.mjs';
import { usesOf } from '../core/in-use.mjs';
import { siteIcon } from './site-icon.mjs';
import { popIn } from './shared-parts.mjs';
import { clockPart } from './clock-face.mjs';
import { markDownloads, meter, newsPart, pinnedTile, playingTile } from './island-parts.mjs';
import { inUseText, lightsPart, usesPart } from './notch-in-use.mjs';

const nameOf = t => t.title || 'A tab';
const mediaTitle = t => `${nameOf(t)}: play, pause, skip`;
const usesTitle = (t, uses) => `${nameOf(t)}: ${inUseText(uses).toLowerCase()}`;

// Where something is seen: one that made room for a tab, or was carried, is beside its own place.
const shownAt = el => {
  const [x = 0, y = 0] = el.style.translate.split(' ').map(parseFloat).filter(Number.isFinite);
  return { x, top: el.offsetTop + y };
};

export class IslandColumn {
  #settings; #tools; #motion; #canPin; #hasBookmarks;
  #drawn = new WeakMap();   // an item's element -> { key, look }: what it is, and what it depends on

  title = 'Pinned tabs';

  // tools: a NotchTools, or null for no widgets.
  constructor({ settings, tools, motion, canPin, hasBookmarks }) {
    this.#settings = settings;
    this.#tools = tools;
    this.#motion = motion;
    this.#canPin = canPin;
    this.#hasBookmarks = hasBookmarks;
  }

  look(s) {
    const list = tabs => tabs.map(t => `${t.id}:${t.icon}:${t.container?.colour ?? ''}:${t.audible ? 1 : 0}${t.muted ? 'm' : ''}${t.sharing}${s.news.get(t.id) ?? ''}`).join(',');
    return `${s.activeId}|${list(s.pinned)}|${s.pinnable?.id ?? ''}|${list(s.using)}|${list(s.playing)}|${s.widgets.join(',')}|${s.clock?.face ?? ''}`;
  }

  // Sections (issue #115): tabs pinned to the notch with a slot for the current one, + and
  // bookmarks, then what is in use and what plays, then the widgets. Those two open their
  // controls; any other tab is gone to.
  parts(s) {
    const items = [];
    const add = (key, look, el) => { this.#drawn.set(el, { key, look }); items.push(el); };
    const rule = name => add(`rule:${name}`, '', h('span', { class: 'vt-island-rule', 'aria-hidden': 'true' }));
    for (const t of s.pinned) {
      const uses = usesOf(t);
      const title = uses.length ? usesTitle(t, uses) : t.audible ? mediaTitle(t) : t.title || t.url;
      const on = t.id === s.activeId, news = s.news.get(t.id);
      add(`tab:${t.id}`, [on, t.audible, title, siteIcon(t), t.container?.colour, news].join('|'), h('span', {
        class: `vt-island-tab${on ? ' vt-on' : ''}`, 'data-act': uses.length ? 'use' : t.audible ? 'media' : 'tab', 'data-tab': t.id, title,
      }, pinnedTile(t), news ? newsPart(news) : null, lightsPart(uses) ?? (t.audible ? h('span', { class: 'vt-island-sound', 'aria-hidden': 'true' }) : null)));
    }
    if (s.pinnable && this.#canPin) {
      // An empty place for the tab in front; with nothing pinned yet it says what it is for.
      const first = !s.pinned.length;
      const combo = formatCombo(this.#settings.get('hotkeys.notchPin'));
      add('slot', [s.pinnable.id, first].join('|'), h('span', { class: 'vt-island-slot', 'data-act': 'pin', 'data-tab': s.pinnable.id, title: `Pin this tab here${combo ? ` (${combo})` : ''}` },
        h('span', { class: 'vt-island-place' }, icon('pin')), first ? h('span', { class: 'vt-island-hint', text: 'Pin tab' }) : null));
    }
    if (items.length) rule('pins');
    add('new', '', h('span', { class: 'vt-island-new', 'data-act': 'new', title: 'New tab' }, icon('plus')));
    if (this.#hasBookmarks) add('bookmarks', '', h('span', { class: 'vt-island-new', 'data-act': 'bookmarks', title: 'Bookmarks' }, icon('bookmark')));
    if (s.using.length || s.playing.length) rule('playing');
    for (const t of s.using) {
      const uses = usesOf(t), title = usesTitle(t, uses);
      add(`use:${t.id}`, [t.icon || t.url, title].join('|'), h('span', { class: 'vt-island-now', 'data-act': 'use', 'data-tab': t.id, title },
        ...playingTile(t, usesPart(uses))));
    }
    for (const t of s.playing) {
      const on = t.audible && !t.muted;
      const title = mediaTitle(t);
      add(`now:${t.id}`, [on, t.icon || t.url, title].join('|'), h('span', { class: on ? 'vt-island-now' : 'vt-island-now vt-paused', 'data-act': 'media', 'data-tab': t.id, title },
        ...playingTile(t, on ? meter() : h('span', { class: 'vt-island-paused' }, icon('pause')))));
    }
    if (s.widgets.length && this.#tools) {
      rule('widgets');
      // The clock is the time itself, at the foot, in place of an icon.
      const face = s.widgets.includes('clock') ? s.clock : null;
      for (const w of s.widgets) if (w !== 'clock') add(`widget:${w}`, '', h('span', { class: 'vt-island-widget', 'data-act': 'widget', 'data-widget': w, title: this.#tools.label(w) }, icon(this.#tools.iconFor(w))));
      if (face) add('widget:clock', face.face, h('span', { class: 'vt-island-clockbtn', 'data-act': 'widget', 'data-widget': 'clock', title: 'Clock' }, clockPart(face)));
      const downloads = items.find(el => el.dataset.widget === 'downloads');
      if (downloads) markDownloads(downloads, s.downloads);
    }
    return items;
  }

  // After a change in the tabs: what is the same stays the same element, what moved glides to its
  // new place and only what is new pops in.
  update(body, s) {
    const old = new Map([...body.children].map(el => [this.#drawn.get(el)?.key, { el, ...shownAt(el) }]));
    const fresh = [];
    const next = this.parts(s).map(el => {
      const { key, look } = this.#drawn.get(el), was = old.get(key);
      if (!was) { fresh.push(el); return el; }
      return this.#drawn.get(was.el).look === look ? was.el : el;
    });
    const tall = body.offsetHeight;
    body.replaceChildren(...next);
    const shift = (body.offsetHeight - tall) / 2;
    for (const el of next) {
      const was = old.get(this.#drawn.get(el).key);
      el.style.translate = '';
      const x = was ? was.x : 0, y = was ? was.top + shift - el.offsetTop : 0;
      if (Math.hypot(x, y) > 1) this.#motion?.animate(el, [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], { spring: 'island' });
    }
    popIn(fresh, this.#motion);
    return true;
  }
}
