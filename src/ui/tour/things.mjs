// Where the things are that the tour is about, in the window.

import { comboKeys } from '../../core/hotkeys.mjs';

// The box of an element, and how round it is. Null for one that does not show.
export function boxOf(el) {
  const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
  if (!w || !h) return null;
  const { borderTopLeftRadius: round } = el.ownerDocument.defaultView.getComputedStyle(el);
  return { x, y, w, h, r: round.endsWith('%') ? Math.min(w, h) / 2 : parseFloat(round) || 0 };
}

// Where the notch is, or the middle of its edge without one.
export const notchBox = ({ win, settings, dock }) => (dock.showsNotch && boxOf(dock.notch)) || { x: isRight(settings) ? win.innerWidth : 0, y: win.innerHeight / 2, w: 0, h: 0, r: 0 };
export const isRight = settings => settings.get('sidebar.side') === 'right';

// Whatever is open over the page, which nothing else should lie on. Of the settings that is the picture
// that is used, where it shows.
export function opened({ win, dock, island, launcher, addressBar, picker, pad, settingsPage }) {
  const shows = el => !!el && el.checkVisibility({ visibilityProperty: true });
  return [
    dock.showsNotch && island.perch, dock.state !== 'hidden' && win.document.querySelector('.vitre .vt-sidebar'), launcher.isOpen && launcher.panel, addressBar?.shown && addressBar.bar, picker?.isOpen && picker.panel,
    pad.isOpen && pad.el, settingsPage.isOpen && [settingsPage.element.querySelector('.vt-st-edgerow'), settingsPage.panel].find(shows),
  ].filter(shows).map(boxOf).filter(Boolean);
}

// With the tabs always open there is no notch, unless it stays beside them.
export const hasNotch = settings => (settings.get('sidebar.autoHide') || settings.get('sidebar.keepNotch')) && settings.get('sidebar.notch') === 'all';

// A stretch of the edge that the sidebar comes in from, clear of the notch, which has the edge
// beside it for itself.
export function edgeBox({ win, settings }) {
  const WIDE = 18, CLEAR = 150, { innerWidth: w, innerHeight: h } = win, middle = settings.get('notch.place') / 100 * h;
  const above = middle - CLEAR, below = h - middle - CLEAR, x = isRight(settings) ? w - WIDE : 0;
  return below >= above ? { x, y: middle + CLEAR - 24, w: WIDE, h: Math.max(60, below), r: 6 } : { x, y: 24, w: WIDE, h: Math.max(60, above), r: 6 };
}

export const keysOf = ({ settings, platform }, key) => comboKeys(settings.get(key), platform);

// The window without the tabs and the notch beside them.
export function besideTabs({ win, root, settings }) {
  const room = parseFloat(root.style.getPropertyValue('--vt-sidebar-room')) || 0, { innerWidth: w, innerHeight: h } = win;
  return { x: isRight(settings) ? 0 : room, y: 0, w: w - room, h };
}
