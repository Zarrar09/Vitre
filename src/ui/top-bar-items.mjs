// What the top bar can show, each made by the function of its name (BAR_ITEMS in top-bar.mjs of
// src/core). To add one, name it there and make it here. A function gets
//   model, nav, spaces, window, now   the tabs, and what the host has of these
//   actions                           what the buttons do
//   menu(items, x, y, options)        opens a menu, as Menu.open does
//   follow(source, update)            calls update() now and on each change, while the item is there
//   until(stop)                       stop() is called when the item goes
// and returns an element, or null when the host has no such thing.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { pageButtons, windowButtons } from './window-buttons.mjs';
import { clockText, shortDate } from '../core/days.mjs';

const MINUTE = 60_000;
const BUTTON = 'vt-icon-button vt-bar-button';

const button = (glyph, label, run) => h('button', { class: BUTTON, type: 'button', title: label, 'aria-label': label, onclick: e => run(e.currentTarget) }, icon(glyph));
const buttons = ({ el, off }, { until }) => { until(off); return el; };

export const TOP_BAR_ITEMS = {
  // Their numbers, in the order of the sidebar's dots. One space alone needs none.
  spaces({ spaces, follow }) {
    if (!spaces) return null;
    const el = h('div', { class: 'vt-bar-spaces', role: 'group', 'aria-label': 'Spaces', onclick: e => { const { space } = e.target.dataset; if (space) spaces.switchTo(space); } });
    follow(spaces, () => {
      el.hidden = spaces.list.length < 2;
      el.replaceChildren(...spaces.list.map(({ id, name }, i) => h('button', { type: 'button', class: 'vt-bar-space', title: name, 'aria-label': name, 'aria-pressed': String(id === spaces.current), 'data-space': id, text: String(i + 1) })));
    });
    return el;
  },

  navigate: bar => (bar.nav ? buttons(pageButtons(bar.nav, BUTTON, bar.menu), bar) : null),
  newTab: ({ actions }) => button('plus', 'New tab', () => actions.newTab()),

  // The page's icon and title. The address bar opens in its place.
  title({ model, actions, follow }) {
    const image = h('img', { alt: '', draggable: 'false' }), name = h('span', { dir: 'auto' });
    const el = h('button', { class: 'vt-bar-title', type: 'button', onclick: actions.openAddressBar }, image, name);
    follow(model, () => {
      const tab = model.active();
      el.hidden = !tab || !!model.home();
      if (el.hidden) return;
      name.textContent = el.title = tab.title;
      showSiteIcon(image, tab);
    });
    return el;
  },

  search: ({ actions }) => button('search', 'Search', () => actions.search()),
  bookmarks: ({ actions }) => (actions.bookmarks ? button('bookmark', 'Bookmarks', from => actions.bookmarks(from)) : null),

  count({ model, actions, follow }) {
    const el = h('button', { class: 'vt-bar-text vt-bar-count', type: 'button', title: 'Tab launcher', onclick: actions.launcher });
    follow(model, () => { const n = model.list().length; el.textContent = n === 1 ? '1 tab' : `${n} tabs`; });
    return el;
  },

  clock({ now, until }) {
    const date = h('span', { class: 'vt-bar-date' }), time = h('b');
    let next = null;
    const tick = () => {
      const t = now();
      date.textContent = shortDate(t);
      time.textContent = clockText(t);
      next = setTimeout(tick, MINUTE - (t % MINUTE));
    };
    tick();
    until(() => clearTimeout(next));
    return h('time', { class: 'vt-bar-text' }, date, time);
  },

  window: bar => (bar.window ? buttons(windowButtons(bar.window), bar) : null),
};
