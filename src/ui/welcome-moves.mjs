// What the first start has someone try (issues #205 and #328), by the step it is in. A move:
//   { icon, title, about, keys, watch(done), make(), at() }
// watch calls done once it was made, by whoever, and gives a function that stops watching. make
// makes it for them, and gives true where watch does not see that. at, optional, gives the element
// of the window it is about.

import { FOODS, HEART, PETS } from './pet-sprites.mjs';
import { thingImage } from './pet-sheet.mjs';
import { comboFromEvent, comboKeys } from '../core/hotkeys.mjs';
import { h } from './dom.mjs';

const ADDRESS_KEYS = 'Mod+L';     // the browser's own
const SHOWN_MS = 2400;            // how long what a move opened for someone stays
const TIMER_MS = 5000;
const SETTLE_MS = 500;            // a split opens with the page that was chosen in front

const keysOf = ({ settings, platform }) => key => comboKeys(settings.get(key), platform);

// done() when an attribute of an element changes and it is so.
function whenMarked(el, attribute, isSo, done) {
  const observer = new el.ownerDocument.defaultView.MutationObserver(() => { if (isSo()) done(); });
  observer.observe(el, { attributes: true, attributeFilter: [attribute] });
  return () => observer.disconnect();
}

// ---- Two pages at once

export function splitMoves(parts) {
  const { model, tabs, pages, settings } = parts, keys = keysOf(parts);
  const tiles = () => { const tab = model.active(); return tab ? tabs.splitOf(tab.id).ids : []; };
  // Calls back with the tiles and the tab in front as they were before a change and are now. Between
  // two tabs there is a moment without one in front.
  const watchTiles = heard => {
    const look = () => ({ ids: tiles(), id: model.active()?.id });
    let before = look();
    return model.on('change', () => { const now = look(); if (!now.id) return; heard(before, now); before = now; });
  };
  const same = (a, b) => a.length > 1 && a.length === b.length && a.every(id => b.includes(id));
  // Whoever closed a page of the two gets them back.
  const pair = () => {
    if (tiles().length > 1) return;
    const night = pages.show('night'), day = pages.show('day');
    tabs.split(day, night);
  };
  const watchPointing = done => {
    let since = 0;
    return watchTiles((before, now) => {
      if (!same(before.ids, now.ids)) since = Date.now();
      else if (before.id !== now.id && Date.now() - since > SETTLE_MS) done();
    });
  };
  return [
    { icon: 'split', title: 'Side by side', about: 'Press the keys, then choose Night', keys: keys('hotkeys.split'),
      watch: done => watchTiles((_, now) => { if (now.ids.length > 1) done(); }),
      make: pair },
    { icon: 'cursor', title: 'Point at one to use it', about: 'No click needed. The line shows which it is',
      watch: watchPointing,
      make() { pair(); const ids = tiles(); tabs.activate(ids[(ids.indexOf(model.active()?.id) + 1) % ids.length]); return true; } },
    { icon: 'swap', title: 'Swap them', about: 'The page goes the way of the arrow', keys: [...comboKeys(settings.get('tabs.tileMoveKeys'), parts.platform), '\u2190 \u2192'],
      watch: done => watchTiles((before, now) => { if (same(before.ids, now.ids) && before.ids.join() !== now.ids.join()) done(); }),
      make() {
        pair();
        const id = model.active()?.id, { ids, layout } = tabs.splitOf(id), first = ids[0] === id;
        tabs.moveTile(id, layout.stacked ? (first ? 'down' : 'up') : (first ? 'right' : 'left'));
      } },
  ];
}

// ---- The notch

export function notchMoves(parts) {
  const { island, model, tabs, tools, pages, settings } = parts, keys = keysOf(parts), at = () => island.notch;
  const inNotch = () => model.all().filter(t => t.notch > 0).map(t => t.id);
  const moves = [
    { icon: 'cursor', title: 'Open it', about: 'Point at it, or rest at the edge beside it', at,
      watch: done => whenMarked(island.notch, 'data-island', () => island.state === 'peek', done),
      make() { island.reach(true); setTimeout(() => island.reach(false), SHOWN_MS); } },
    { icon: 'pin', title: 'Pin this page', about: 'It stays in sight there, one press away', keys: keys('hotkeys.notchPin'), at,
      watch: done => { let before = inNotch(); return model.on('change', () => { const now = inNotch(); if (now.some(id => !before.includes(id))) done(); before = now; }); },
      make: () => tabs.setNotch(pages.show('day'), true) },
  ];
  // One that somebody set themselves is left alone.
  if (!tools.activity() && settings.get('notch.timer')) moves.push(
    { icon: 'hourglass', title: 'Five seconds', about: 'Timers, notes, downloads and music live there too', at,
      watch: done => tools.on(() => { if (tools.activity()?.kind === 'alarm') done(); }),
      make: () => tools.startTimer(TIMER_MS, { quiet: true }) });
  return moves;
}

// ---- The pet

const drawn = picture => h('span', { class: 'vt-pet-thing', style: { backgroundImage: thingImage(picture) } });

export function petMoves({ pet, settings }) {
  const kind = settings.get('notch.pet'), at = () => pet.el;
  if (!PETS[kind]) return [];
  return [
    { icon: drawn(HEART), title: 'Stroke it', about: 'Move the pointer over it, back and forth', at, watch: done => pet.on('stroke', done), make: () => pet.caress() },
    { icon: drawn(FOODS[kind]), title: 'Feed it', about: 'A click gives it what it likes', at, watch: done => pet.on('feed', done), make: () => pet.feed() },
  ];
}

// ---- Getting around

// done() when somebody goes to the address bar. Its focus says nothing: at home it is given that.
function watchAddress(bar, platform, done) {
  const win = bar.ownerDocument.defaultView;
  const onKey = e => { if (comboFromEvent(e, platform) === ADDRESS_KEYS) done(); };
  win.addEventListener('keydown', onKey, true);
  bar.addEventListener('pointerdown', done);
  return () => {
    win.removeEventListener('keydown', onKey, true);
    bar.removeEventListener('pointerdown', done);
  };
}

export function aroundMoves(parts) {
  const { root, settings, platform, dock, launcher, island, addressBar } = parts, keys = keysOf(parts);
  const hides = settings.get('sidebar.autoHide'), side = settings.get('sidebar.side');
  const heard = done => e => { if (e.detail.open) done(); };
  const moves = [
    { icon: 'sidebar', title: 'Your tabs', keys: keys('hotkeys.sidebar'), at: () => (hides ? island.notch : null),
      about: hides ? `Go to the ${side} edge, or press` : 'Put them away, and back, with',
      // One that stays is put away or brought back instead.
      watch: done => whenMarked(root, 'data-vt-sidebar', () => !hides || dock.state !== 'hidden', done),
      make() { if (hides) dock.peek({ wait: SHOWN_MS }); else { dock.toggle(); setTimeout(() => dock.toggle(), SHOWN_MS / 2); } } },
    { icon: 'launcher', title: 'Jump to a tab', keys: keys('hotkeys.launcher'), about: 'All of them, around your pointer',
      watch: done => { const on = heard(done); root.addEventListener('vitre-launcher', on); return () => root.removeEventListener('vitre-launcher', on); },
      make: () => launcher.open() },
  ];
  if (addressBar) moves.push(
    { icon: 'search', title: 'Go anywhere', keys: comboKeys(ADDRESS_KEYS, platform), about: 'An address or a search, from any page',
      watch: done => watchAddress(addressBar.bar, platform, done), make() { addressBar.show({ focus: true }); return true; } });
  return moves;
}
