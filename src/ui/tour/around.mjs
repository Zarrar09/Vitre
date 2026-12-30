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
  // This page, or any other that somebody would rather have there.
  const pinned = () => model.all().filter(tab => tab.notch > 0).map(tab => tab.id);
  const tiles = () => {
    const { els, update } = petTiles(settings);
    return { el: h('div', { class: 'vt-tour-pets', role: 'group', 'aria-label': 'Pet' }, ...els), enter() { update(); return settings.on('notch.pet', update); } };
  };
  let stroked = false, had = [];
  return {
    name: 'notch', page: 'day',
    tasks: [
      { title: 'This is the notch', line: 'It stays on top of every page, with the things you need again and again.', task: 'Point at it.', gesture: 'point', fits,
        at: () => island.notch, isDone: () => island.state === 'peek',
        show: () => island.reach(true), enter: () => () => island.reach(false),
        cheer: 'It opens for as long as you point at it. In here you find:', points: inside },
      { title: 'Keep a page on it', line: 'For the ones you go back to all day, such as your mail or your music.', task: 'Pin this page to it.', keys: keysOf(parts, 'hotkeys.notchPin'), fits,
        enter() { const id = pages.idOf('day'); if (pinned().includes(id)) tabs.setNotch(id, false); had = pinned().filter(own => own !== id); },
        at: () => island.notch, isDone: () => pinned().some(id => !had.includes(id)), show: () => tabs.setNotch(pages.show('day'), true),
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
      { title: 'Tabs wait at the edge', line: 'All tabs, bookmarks and spaces are in the sidebar, out of the way.', task: pushes ? 'Push against the edge, or press' : 'Put them away, or bring them back', keys: keysOf(parts, 'hotkeys.sidebar'), gesture: pushes ? 'push' : null,
        at: () => (pushes && dock.state === 'hidden' ? edgeBox(parts) : null), isDone: () => dock.state !== was,
        show() { if (hides) dock.peek({ wait: SHOWN_MS }); else dock.toggle(); }, press: () => dock.toggle(),
        enter() { was = dock.state; return () => { settings.set('sidebar.autoHide', hides); dock.hide(); }; },
        cheer: () => (dock.state === 'hidden' ? 'The page has all the room without them, and the same keys bring them back.' : dock.state === 'docked' ? 'Now they stay, and the same keys put them away again.' : 'They go again once you leave them. The keys have them stay.') },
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

export function sound({ island, tools, model, pages, settings, tones }) {
  const id = () => pages.idOf('day');
  const quiet = () => !pages.hums || !!model.get(id())?.muted || tools.volumeOf(id()) < 1;
  const fits = () => hasNotch(settings);
  // What is to be pressed next on the way to the pause button: that, or what opens it, or the notch.
  const pause = () => (island.card === 'media' ? island.perch.querySelector('[data-tool="pause"]') : null);
  const playing = () => (island.state === 'peek' ? island.notch.querySelector(`[data-act="media"][data-tab="${id()}"]`) : null);
  let moves = 0;             // that were shown on that way
  return {
    name: 'sound', page: 'day',
    enter() { tones.hush(true); return () => { pages.hum(false); island.closeCard(); island.reach(false); tones.hush(false); }; },
    tasks: [
      { title: 'This page can play', line: 'Like a song or a video in any of your tabs.', task: 'Press the sun, and watch the notch.', gesture: 'press', fits,
        at: () => pages.sun, isDone: () => pages.hums, show: () => pages.hum(true),
        cheer: 'The notch shows what plays, whichever tab it is in.' },
      { title: 'Hush it from anywhere', line: 'No need to look for the tab that makes the noise.', task: () => (pause() ? 'Press pause.' : playing() ? 'Point at the sun in it.' : 'Point at the notch.'), gesture: () => (pause() ? 'press' : 'point'), fits,
        at: () => (pages.sun, pause() ?? playing() ?? island.notch), beside: () => island.perch, isDone: quiet,
        // Three moves at most: a slow computer may not have the notch open yet when it is asked next.
        show() {
          const tile = playing();
          if (pause() || ++moves > 2) { moves = 0; pages.hum(false); return null; }
          if (tile || moves > 1) island.openCard('media', (tile ?? island.notch).getBoundingClientRect(), { tab: id() }); else island.reach(true);
          return 'more';
        },
        cheer: 'The volume, the next song and the way to its tab are in the same place.' },
    ],
  };
}
