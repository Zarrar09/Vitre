// Where the things are that the tour is about, in the window.

import { comboKeys } from '../../core/hotkeys.mjs';

// The box of an element, and how round it is. Null for one that does not show.
export function boxOf(el) {
  const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
  if (!w || !h) return null;
  const { borderTopLeftRadius: round } = el.ownerDocument.defaultView.getComputedStyle(el);
  return { x, y, w, h, r: round.endsWith('%') ? Math.min(w, h) / 2 : parseFloat(round) || 0 };
}

// With the tabs always open there is no notch, unless it stays beside them.
export const hasNotch = settings => (settings.get('sidebar.autoHide') || settings.get('sidebar.keepNotch')) && settings.get('sidebar.notch') === 'all';

// A stretch of the edge that the sidebar comes in from, clear of the notch, which has the edge
// beside it for itself.
export function edgeBox({ win, settings }) {
  const WIDE = 18, CLEAR = 150, { innerWidth: w, innerHeight: h } = win, middle = settings.get('notch.place') / 100 * h;
  const above = middle - CLEAR, below = h - middle - CLEAR, x = settings.get('sidebar.side') === 'right' ? w - WIDE : 0;
  return below >= above ? { x, y: middle + CLEAR - 24, w: WIDE, h: Math.max(60, below), r: 6 } : { x, y: 24, w: WIDE, h: Math.max(60, above), r: 6 };
}

export const keysOf = ({ settings, platform }, key) => comboKeys(settings.get(key), platform);

// The window without the tabs and the notch beside them.
export function besideTabs({ win, root, settings }) {
  const room = parseFloat(root.style.getPropertyValue('--vt-sidebar-room')) || 0, { innerWidth: w, innerHeight: h } = win;
  return { x: settings.get('sidebar.side') === 'right' ? 0 : room, y: 0, w: w - room, h };
}
