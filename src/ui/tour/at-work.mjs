// Pages side by side, notes over them, and the settings.

import { hasNotch, edgeBox, keysOf } from './things.mjs';
import { comboKeys } from '../../core/hotkeys.mjs';

const GLIDE_MS = 900;       // the notch going down and back for someone who watches
const PAGE_MS = 2100;       // each page of the settings that is only shown

export function split(parts) {
  const { win, model, tabs, pages, picker, settings, platform } = parts;
  if (!picker) return null;
  const tiles = () => { const tab = model.active(); return tab ? tabs.splitOf(tab.id) : { ids: [], layout: {} }; };
  const isSplit = () => tiles().ids.length > 1;
  const other = () => { const { ids } = tiles(), at = ids.indexOf(model.active()?.id); return ids[(at + 1) % ids.length]; };
  // Which half of the window it has, with room for the line around it.
  const otherBox = () => {
    const { ids, layout } = tiles();
    if (ids.length !== 2) return null;
    const { innerWidth: w, innerHeight: h } = win, second = ids.indexOf(other()), IN = 26;
    const box = layout.stacked ? { x: 0, y: second * h / 2, w, h: h / 2 } : { x: second * w / 2, y: 0, w: w / 2, h };
    return { x: box.x + IN, y: box.y + IN, w: box.w - 2 * IN, h: box.h - 2 * IN, r: 18 };
  };
  let was = null;         // the tiles and the tab in front as a task found them
  const found = () => { was = { ids: tiles().ids.join(), id: model.active()?.id }; };
  const held = comboKeys(`${settings.get('tabs.tileMoveKeys')}+ArrowLeft`, platform).slice(0, -1);
  const pair = () => { if (!isSplit()) tabs.split(pages.show('day'), pages.idOf('night') ?? pages.show('night')); };
  return {
    name: 'split', page: 'day',
    // Night first, so that it is the tab used last, which the picker offers.
    enter() {
      pages.show('night');
      pages.show('day');
      return () => {
        picker.close({ restore: false });
        if (model.active()?.split) tabs.endSplit(model.active().id);
      };
    },
    tasks: [
      { title: 'Two pages at once', keys: keysOf(parts, 'hotkeys.split'),
        isDone: () => picker.isOpen || isSplit(), show: () => picker.open(pages.show('day')) },
      { title: 'Put Night beside it', line: 'Press it, or Enter.', gesture: 'press', keepsFocus: true,
        at: () => picker.list.querySelector('.vt-on') ?? picker.panel, holds: () => picker.isOpen || isSplit(), isDone: isSplit,
        show() { picker.close({ restore: false }); pair(); } },
      { title: 'Now point at the other', line: 'No click needed.', gesture: 'point', lit: false, enter: found,
        at: otherBox, holds: isSplit, isDone: () => isSplit() && model.active()?.id !== was.id, show: () => tabs.activate(other()),
        cheer: 'The line shows where you are.' },
      { title: 'And move them around', keys: [...held, 'Left', 'Right'], rounds: [[...held, 'Right'], [...held, 'Left']], enter: found,
        holds: isSplit, isDone: () => isSplit() && tiles().ids.join() !== was.ids,
        show() {
          const { ids, layout } = tiles(), first = ids[0] === model.active()?.id;
          tabs.moveTile(model.active().id, layout.stacked ? (first ? 'down' : 'up') : (first ? 'right' : 'left'));
        },
        cheer: 'Up to four pages, whichever way you like.', rest: 2400 },
    ],
  };
}

export function notes(parts) {
  const { pad } = parts;
  let had = 0;
  return {
    name: 'notes', page: 'day',
    enter: () => () => pad.close(),
    tasks: [
      { title: 'Notes, over any page', keys: keysOf(parts, 'hotkeys.pad'), isDone: () => pad.isOpen, show: () => pad.open() },
      { title: 'Draw something', gesture: 'draw', keepsFocus: true, lit: false, side: 'left', enter() { had = pad.items.length; },
        at: () => pad.bodyEl, holds: () => pad.isOpen, isDone: () => pad.items.length > had, show() { had = -1; },
        cheer: 'Or write. It stays there for later.', rest: 2200 },
    ],
  };
}

// The pages of the settings that are turned over, with what is on them.
const PAGES = [['appearance', 'Glass, colours, pictures, even your pointer'], ['layout', 'Tabs that stay, or on the other side'], ['tabs', 'What the keys show you'], ['shortcuts', 'Every key, the way you like it']];

export function settings(parts) {
  const { win, settings: store, settingsPage, dock } = parts;
  const PLACED = ['notch.place', 'notch.gap', 'sidebar.side'], place = () => PLACED.map(key => store.get(key)).join();
  const picture = () => settingsPage.element?.querySelector('.vt-st-edgerow .vt-st-notch');
  const gear = () => win.document.querySelector('.vitre .vt-sb-settings');
  let was = '', shown = 0, timer = 0;

  // Down and back again, as a hand would.
  const glide = () => {
    const from = store.get('notch.place'), by = from > 60 ? -16 : 16, start = win.performance.now();
    const step = now => {
      const part = Math.min(1, (now - start) / GLIDE_MS);
      store.set('notch.place', part < 1 ? Math.round(from + by * Math.sin(part * Math.PI)) : from);
      if (part < 1) win.requestAnimationFrame(step); else was = '';
    };
    win.requestAnimationFrame(step);
  };
  const turn = () => {
    settingsPage.show(PAGES[shown][0]);
    timer = win.setTimeout(() => { shown++; if (shown < PAGES.length) turn(); }, PAGE_MS);
  };
  const isAway = () => dock.state === 'hidden' && store.get('sidebar.revealOnEdge');
  return {
    name: 'settings', page: 'day',
    enter: () => () => settingsPage.close(),
    tasks: [
      { title: 'Everything can be yours', line: () => (isAway() ? 'Bring in your tabs.' : 'Press the gear.'), keys: keysOf(parts, 'hotkeys.settings'), gesture: () => (isAway() ? 'push' : 'press'),
        at: () => (isAway() ? edgeBox({ win, settings: store }) : dock.state === 'hidden' ? null : gear()), isDone: () => settingsPage.isOpen, show: () => settingsPage.open() },
      { title: 'Drag the notch', line: 'The real one goes along.', gesture: 'drag', lit: 'ring', side: 'left', keepsFocus: true, fits: () => hasNotch(store),
        enter() { settingsPage.show('notch'); was = place(); },
        at: picture, holds: () => settingsPage.isOpen, isDone: () => place() !== was && !win.document.querySelector('.vt-guides[data-on]'), show: glide,
        cheer: 'Anywhere along the edge, on either side.' },
      { title: 'And so much more', line: () => PAGES[Math.min(shown, PAGES.length - 1)][1], lit: 'ring', side: 'bottom', beside: () => settingsPage.navItems.at(-1), keepsFocus: true,
        enter() { shown = 0; turn(); return () => win.clearTimeout(timer); },
        at: () => settingsPage.navItems.find(item => item.dataset.page === settingsPage.page), holds: () => settingsPage.isOpen, isDone: () => shown >= PAGES.length, rest: 500 },
    ],
  };
}
