// A small picture of a Vitre window: its background, the sidebar in its glass with window
// buttons, address and tabs, and a page beside it. It carries the window's own tokens, so the
// background, the accent and the light or dark scheme are real and not a copy of them. The
// themes in the settings are drawn with it (issue #111), and the first screen there.

import { h } from './dom.mjs';

const bar = (cls = '') => h('span', { class: cls });
const tab = on => h('span', { class: 'vt-st-pv-tab', 'data-on': on || null }, bar('vt-st-pv-icon'), bar('vt-st-pv-text'));

// Light or dark, for a picture of a page to follow; none is the system's.
export const schemeOf = get => (get('appearance.theme') === 'system' ? null : get('appearance.theme'));

// get(key): the value of a setting. backdrop: the background in use, as theme.mjs names it on the
// root. parts: more to see of how the window is laid out, as
// { right, wide: how much of it the sidebar takes, address: 'top' | 'centre' | 'bottom' | null }.
export function windowPicture(get, { backdrop = null, parts = null } = {}) {
  const solid = get('appearance.transparency') === 'reduced';
  return h('span', {
    class: 'vt-st-preview vitre-tokens', 'aria-hidden': 'true',
    'data-vt-theme': schemeOf(get),
    'data-vt-transparency': get('appearance.transparency'),
    'data-vt-bg': backdrop,
    'data-pv-glass': solid ? 'solid' : get('appearance.sidebarGlass'),
    'data-right': parts?.right || null,
    style: {
      // The window's values, scaled to a window about a seventh of the size.
      '--pv-r': `${Math.max(2, Math.round(get('appearance.radius') / 3))}px`,
      '--pv-blur': `${Math.round(get('appearance.blur') / 7)}px`,
      '--pv-opacity': String(get('appearance.opacity')),
      ...parts && { '--pv-wide': `${parts.wide}%` },
    },
  },
    h('span', { class: 'vt-st-pv-side' },
      h('span', { class: 'vt-st-pv-dots' }, bar(), bar(), bar()),
      bar('vt-st-pv-addr'), tab(true), tab(false), tab(false), tab(false)),
    h('span', { class: 'vt-st-pv-page' },
      bar('vt-st-pv-nav'), bar('vt-st-pv-hero'), bar('vt-st-pv-text'), bar('vt-st-pv-text vt-st-pv-short'),
      parts?.address ? h('span', { class: 'vt-st-pv-bar', 'data-at': parts.address }) : null));
}
