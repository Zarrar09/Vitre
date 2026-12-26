// The parts of the window that are out of sight, where they come from, and what the notch is for.

import { h } from '../dom.mjs';
import { petTiles } from '../pet-tiles.mjs';
import { PETS } from '../pet-sprites.mjs';
import { comboKeys } from '../../core/hotkeys.mjs';
import { edgeBox, hasNotch, keysOf } from './things.mjs';

const ADDRESS_KEYS = 'Mod+L';     // the browser's own
const SHOWN_MS = 6000;            // what was opened for someone stays until the tour goes on

export function notch(parts) {
  const { island, model, tabs, pages, pet, settings, tools } = parts;
  const fits = () => hasNotch(settings);
  // The clock is no icon there, but the time itself.
  const inside = () => tools.widgets.filter(name => name !== 'clock').map(name => [tools.iconFor(name), tools.label(name)]);
  const pinned = () => { const id = pages.idOf('day'); return !!id && model.get(id)?.notch > 0; };
  const tiles = () => {
    const { els, update } = petTiles(settings);
    return { el: h('div', { class: 'vt-tour-pets', role: 'group', 'aria-label': 'Pet' }, ...els), enter() { update(); return settings.on('notch.pet', update); } };
  };
  let stroked = false;
  return {
    name: 'notch', page: 'day',
    tasks: [
      { title: 'This is the notch', line: 'It stays on top of every page, with the things you need again and again.', task: 'Point at it.', gesture: 'point', fits,
        at: () => island.notch, isDone: () => island.state === 'peek',
        show: () => island.reach(true), enter: () => () => island.reach(false),
        cheer: 'It opens for as long as you point at it. In here you find:', points: inside },
      { title: 'Keep a page on it', line: 'For the ones you go back to all day, such as your mail or your music.', task: 'Pin this page to it.', keys: keysOf(parts, 'hotkeys.notchPin'), fits,
        at: () => island.notch, isDone: pinned, show: () => tabs.setNotch(pages.show('day'), true),
        cheer: () => (settings.get('notch.jumpKeys') ? 'Its icon stays there now. A press opens the page, and so does Alt+1.' : 'Its icon stays there now. A press opens the page.') },
      { title: 'Somebody lives up here', line: 'Your pet walks about on the notch. Pick the one you like.', task: 'Stroke it, back and forth.', gesture: 'stroke', body: tiles, fits: () => fits() && !!PETS[settings.get('notch.pet')],
        at: () => pet.el, isDone: () => stroked, show: () => pet.caress(),
        enter() { stroked = false; return pet.on('stroke', () => { stroked = true; }); },
        cheer: 'It sleeps, plays and gets hungry. A click on it gives it something to eat.' },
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
      { title: 'Your tabs wait at the edge', line: 'All tabs, bookmarks and spaces are in the sidebar, out of the way.', task: pushes ? 'Push against the edge, or press' : 'Put them away, or bring them back', keys: keysOf(parts, 'hotkeys.sidebar'), gesture: pushes ? 'push' : null,
        at: () => (pushes && dock.state === 'hidden' ? edgeBox(parts) : null), isDone: () => dock.state !== was,
        show() { if (hides) dock.peek({ wait: SHOWN_MS }); else dock.toggle(); },
        enter() { was = dock.state; return () => { settings.set('sidebar.autoHide', hides); dock.hide(); }; },
        cheer: hides ? 'They go again once you leave them. If you like them there for good, the settings can do that.' : 'The page has all the room without them, and the same keys bring them back.' },
      { title: 'Jump to any tab', line: 'Your open tabs come to the pointer, wherever it is.', task: 'Call them.', keys: keysOf(parts, 'hotkeys.launcher'),
        at: () => launcher.panel, lit: false, isDone: () => launcher.isOpen, show: () => launcher.open(),
        enter: () => () => launcher.close(),
        cheer: 'Press the one you want, or type a few letters of its name.' },
      { title: 'Go anywhere', line: 'The address bar hides as well, until you want to go somewhere.', task: 'Bring it in.', keys: comboKeys(ADDRESS_KEYS, platform), fits: () => !!addressBar,
        at: () => (addressBar.shown ? addressBar.bar : null), lit: false,
        isDone: () => addressBar.bar.contains(win.document.activeElement), show: () => addressBar.show({ focus: true }),
        enter: () => () => { if (addressBar.auto) addressBar.hide(); },
        cheer: 'Type an address, or anything you want to search for. The top edge of the window brings it in too.' },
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
      { title: 'This page can play something', line: 'Like a song or a video in any of your tabs.', task: 'Press the sun, and watch the notch.', gesture: 'press', fits,
        at: () => pages.sun, isDone: () => pages.hums, show: () => pages.hum(true),
        cheer: 'The notch shows what plays, whichever tab it is in.' },
      { title: 'Hush it from anywhere', line: 'No need to look for the tab that makes the noise.', task: 'Point at the notch, then press pause.', gesture: 'point', fits,
        at: () => (pages.sun, island.perch), isDone: quiet, show: () => pages.hum(false),
        cheer: 'The volume, the next song and the way to its tab are in the same place.' },
    ],
  };
}
