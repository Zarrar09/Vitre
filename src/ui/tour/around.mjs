// The parts of the window that are out of sight, where they come from, and what the notch is for.

import { h } from '../dom.mjs';
import { petTiles } from '../pet-tiles.mjs';
import { PETS } from '../pet-sprites.mjs';
import { comboKeys } from '../../core/hotkeys.mjs';
import { edgeBox, hasNotch, keysOf } from './things.mjs';

const ADDRESS_KEYS = 'Mod+L';     // the browser's own
const SHOWN_MS = 6000;            // what was opened for someone stays until the tour goes on

export function notch(parts) {
  const { island, model, tabs, pages, pet, settings } = parts;
  const fits = () => hasNotch(settings);
  const pinned = () => { const id = pages.idOf('day'); return !!id && model.get(id)?.notch > 0; };
  const tiles = () => {
    const { els, update } = petTiles(settings);
    return { el: h('div', { class: 'vt-tour-pets', role: 'group', 'aria-label': 'Pet' }, ...els), enter() { update(); return settings.on('notch.pet', update); } };
  };
  let stroked = false;
  return {
    name: 'notch', page: 'day',
    tasks: [
      { title: 'This is the notch', line: 'Point at it.', gesture: 'point', fits,
        at: () => island.notch, isDone: () => island.state === 'peek',
        show: () => island.reach(true), enter: () => () => island.reach(false),
        cheer: 'Tabs, music, timers, downloads: all in here.', rest: 2600 },
      { title: 'Keep a page on it', keys: keysOf(parts, 'hotkeys.notchPin'), fits,
        at: () => island.notch, isDone: pinned, show: () => tabs.setNotch(pages.show('day'), true),
        cheer: 'One press away, always.' },
      { title: 'Somebody lives up here', line: 'Stroke it, back and forth.', gesture: 'stroke', body: tiles, fits: () => fits() && !!PETS[settings.get('notch.pet')],
        at: () => pet.el, isDone: () => stroked, show: () => pet.caress(),
        enter() { stroked = false; return pet.on('stroke', () => { stroked = true; }); },
        cheer: 'It sleeps, plays and gets hungry.' },
    ],
  };
}

export function edges(parts) {
  const { win, settings, platform, dock, launcher, addressBar } = parts;
  const hides = settings.get('sidebar.autoHide'), pushes = hides && settings.get('sidebar.revealOnEdge');
  let was = null;
  return {
    name: 'edges', page: 'day',
    tasks: [
      { title: 'Your tabs wait at the edge', line: pushes ? 'Push against it, or press' : 'Put them away, and back', keys: keysOf(parts, 'hotkeys.sidebar'), gesture: pushes ? 'push' : null,
        at: () => (pushes && dock.state === 'hidden' ? edgeBox(parts) : null), isDone: () => dock.state !== was,
        show() { if (hides) dock.peek({ wait: SHOWN_MS }); else dock.toggle(); },
        enter() { was = dock.state; return () => { settings.set('sidebar.autoHide', hides); dock.hide(); }; },
        cheer: 'There when you want them, gone when you do not.', rest: 2400 },
      { title: 'Jump to any tab', keys: keysOf(parts, 'hotkeys.launcher'),
        at: () => launcher.panel, lit: false, isDone: () => launcher.isOpen, show: () => launcher.open(),
        enter: () => () => launcher.close(),
        cheer: 'All around your pointer. Type to find one.', rest: 2800 },
      { title: 'Go anywhere', keys: comboKeys(ADDRESS_KEYS, platform), fits: () => !!addressBar,
        at: () => (addressBar.shown ? addressBar.bar : null), lit: false,
        isDone: () => addressBar.bar.contains(win.document.activeElement), show: () => addressBar.show({ focus: true }),
        enter: () => () => { if (addressBar.auto) addressBar.hide(); },
        cheer: 'An address or a search. The top edge brings it in too.', rest: 2800 },
    ],
  };
}

export function sound({ island, tools, model, pages, settings }) {
  const id = () => pages.idOf('day');
  const quiet = () => !pages.hums || !!model.get(id())?.muted || tools.volumeOf(id()) < 1;
  const fits = () => hasNotch(settings);
  return {
    name: 'sound', page: 'day',
    enter: () => () => pages.hum(false),
    tasks: [
      { title: 'Press the sun', line: 'It knows a tune.', gesture: 'press', fits,
        at: () => pages.sun, isDone: () => pages.hums, show: () => pages.hum(true),
        cheer: 'Now look at the notch.', rest: 1700 },
      { title: 'Hush it from anywhere', line: 'Point at the notch and press pause.', gesture: 'point', fits,
        at: () => (pages.sun, island.perch), isDone: quiet, show: () => pages.hum(false),
        cheer: 'Whatever plays, in any tab. Its volume too.', rest: 2400 },
    ],
  };
}
