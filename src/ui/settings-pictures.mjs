// The picture on each tile of the settings' first screen (issue #56): not a sign for the page but
// how it is set now. Each is a function of
// { get(key): a setting, backdrop: the background in use, platform, logo, version }, by the page's id.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { edgePage, notchShape, showNotch } from './notch-picture.mjs';
import { petImage } from './pet-sheet.mjs';
import { PETS } from './pet-sprites.mjs';
import { schemeOf, windowPicture } from './window-picture.mjs';
import { comboKeys } from '../core/hotkeys.mjs';

const part = (cls, ...children) => h('span', { class: cls }, ...children);
const several = (n, make) => Array.from({ length: n }, (_, i) => make(i));

// The launcher's looks, each with its second tab picked.
const round = cls => () => part(cls, ...several(6, i => {
  const angle = (i - 1.5) * Math.PI / 3;
  return h('i', { 'data-on': i === 1 || null, style: { left: `${50 + 33 * Math.cos(angle)}%`, top: `${50 + 33 * Math.sin(angle)}%` } });
}));
const LAUNCHERS = {
  circle: round('vt-st-pic-round vt-st-pic-disc'),
  ring: round('vt-st-pic-round'),
  list: () => part('vt-st-pic-list', ...several(4, i => h('span', { 'data-on': i === 1 || null }, h('i'), part('vt-st-pv-text')))),
  cards: () => part('vt-st-pic-cards', ...several(3, i => h('span', { 'data-on': i === 1 || null }, part('vt-st-pv-text'), h('i')))),
};

const site = on => h('span', { class: 'vt-st-pic-site', 'data-on': on || null }, part('vt-st-pv-nav'), part('vt-st-pv-hero'), part('vt-st-pv-text'));

export const PICTURES = {
  // The glass, text, corners and colours in use.
  appearance: () => part('vt-st-pic-look', h('b', { text: 'Aa' }), part('vt-st-pv-text'), part('vt-st-pic-colours', h('i'), h('i'), h('i'))),

  layout: ({ get, backdrop }) => windowPicture(get, { backdrop, parts: {
    right: get('sidebar.side') === 'right',
    wide: Math.round(get('sidebar.width') / 8),
    address: get('layout.addressBar') === 'keyboard only' ? null : get('layout.addressBarPosition'),
  } }),

  notch: ({ get }) => {
    const notch = notchShape(), pet = PETS[get('notch.pet')];
    showNotch(notch, get);
    if (pet) notch.append(h('span', { class: 'vt-st-pic-pet', style: { backgroundImage: petImage(pet) } }));
    return h('span', { class: 'vt-st-edge', 'data-right': get('sidebar.side') === 'right' || null, 'data-line': get('sidebar.notch') === 'line' || null }, edgePage(), notch);
  },

  tabs: ({ get }) => LAUNCHERS[get('launcher.layout')](),

  split: ({ get }) => h('span', { class: 'vt-st-pic-split', 'data-vt-theme': schemeOf(get), 'data-bar': get('layout.topBar') !== 'off' || null }, site(true), site(false)),

  // A tab on its way, with where it was: none of it without motion, a trace with less.
  motion: ({ get }) => part('vt-st-pic-motion', ...several({ full: 4, reduced: 2 }[get('motion.mode')] ?? 1, i => h('i', { style: { '--back': i } })).reverse()),

  // The first two shortcuts that are set, as keys to press.
  shortcuts: ({ get, platform }) => part('vt-st-pic-keys', ...['hotkeys.search', 'hotkeys.launcher', 'hotkeys.sidebar', 'hotkeys.settings']
    .map(key => comboKeys(get(key), platform)).filter(keys => keys.length).slice(0, 2)
    .map(keys => part('', ...keys.map(text => h('kbd', { text }))))),

  about: ({ logo, version }) => part('vt-st-pic-about',
    logo ? h('img', { src: logo, alt: '', draggable: 'false' }) : icon('info'),
    version ? h('span', { text: `Vitre ${version}` }) : null),
};
