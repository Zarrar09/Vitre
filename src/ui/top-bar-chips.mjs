// What the top bar shows, as chips on the Window page (issue #51): a press shows an item or takes
// it off, and a drag or the arrow keys give it its place. The bar follows at once.

import { flip, h, swallowClick } from './dom.mjs';
import { icon } from './icon.mjs';
import { BAR_ITEMS, moveItem, readItems, toggleItem, writeItems } from '../core/top-bar.mjs';

const KEY = 'layout.topBarItems';
const HELP = 'Press one to show it. Drag it to its place: what is before the page title sits left of it.';
const ICONS = { spaces: 'apps', navigate: 'back', newTab: 'plus', title: 'document', search: 'search', bookmarks: 'bookmark', count: 'tabs', clock: 'clock', window: 'maximize' };
const SLOP = 5;     // pixels before a press is a drag

export function topBarChips(settings, motion) {
  const items = () => readItems(settings.get(KEY));
  const put = next => settings.set(KEY, writeItems(next));

  const chips = new Map(Object.entries(BAR_ITEMS).map(([name, label]) => {
    const input = h('input', { type: 'checkbox', onchange: () => put(toggleItem(items(), name)), onkeydown: e => step(e, name) });
    return [name, h('label', { class: 'vt-st-chip', 'data-item': name, onpointerdown: e => drag(e, name) }, input, h('span', {}, icon(ICONS[name]), label))];
  }));
  const inputOf = name => chips.get(name).firstElementChild;
  const list = h('div', { class: 'vt-st-barchips' }, ...chips.values());

  const step = (e, name) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    const now = items();
    put(moveItem(now, name, now.findIndex(i => i.name === name) + by));
    inputOf(name).focus();
  };

  // The place among them that the pointer asks for, by where they are laid out and not where they
  // are sliding to. It has to pass the middle of a chip, or two of unlike widths would go on
  // changing places under it.
  const placeAt = (e, name) => {
    const box = list.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    const all = [...list.children], from = all.indexOf(chips.get(name));
    const to = all.findIndex(c => x >= c.offsetLeft && x <= c.offsetLeft + c.offsetWidth && y >= c.offsetTop && y <= c.offsetTop + c.offsetHeight);
    if (to < 0 || to === from) return from;
    const past = x - all[to].offsetLeft - all[to].offsetWidth / 2;
    return (to > from ? past > 0 : past < 0) ? to : from;
  };

  const drag = (press, name) => {
    if (press.button !== 0) return;
    const chip = chips.get(name), win = chip.ownerDocument.defaultView;
    const move = e => {
      if (!chip.hasAttribute('data-dragged')) {
        if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < SLOP) return;
        chip.toggleAttribute('data-dragged', true);
      }
      const to = placeAt(e, name);
      if (to !== [...list.children].indexOf(chip)) put(moveItem(items(), name, to));
    };
    const done = () => {
      win.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel']) win.removeEventListener(type, done);
      if (!chip.hasAttribute('data-dragged')) return;
      chip.removeAttribute('data-dragged');
      swallowClick(list);
    };
    win.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel']) win.addEventListener(type, done);
  };

  const el = h('div', { class: 'vt-st-row vt-st-chips', role: 'group', 'aria-label': 'What the top bar shows', 'data-search': `top bar status ${Object.values(BAR_ITEMS).join(' ')}`.toLowerCase() },
    h('div', { class: 'vt-st-help', text: HELP }), list);
  const update = () => {
    el.toggleAttribute('data-off', settings.get('layout.topBar') === 'off');
    const now = items(), slide = flip(list, motion, ':scope > *');
    for (const { name, shown } of now) inputOf(name).checked = shown;
    if (now.some(({ name }, i) => list.children[i] !== chips.get(name))) { list.append(...now.map(({ name }) => chips.get(name))); slide(); }
  };
  update();
  return { el, update, keys: [KEY, 'layout.topBar'] };
}
