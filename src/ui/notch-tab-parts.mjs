// What the notch's cards about a tab are made of: what it plays (notch-media.mjs) and what it
// uses (notch-in-use.mjs).

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { iconTile } from './site-icon.mjs';
import { siteOf } from '../core/address.mjs';

const STEP = 0.05;   // of the volume, for a notch of the wheel

// A press on something in a card is the card's own.
export const own = fn => e => { e.stopPropagation(); fn(); };

export const cardHead = (glyph, text) => h('div', { class: 'vt-tool-head' }, icon(glyph), h('span', { text }));

// name is for tests and styles, label what it says.
export const cardButton = (name, label, fn, cls = '') =>
  h('button', { type: 'button', class: `vt-tool-btn${cls}`, 'data-tool': name, onclick: own(fn) }, h('span', { text: label }));

// The tab with its icon and two lines, which goes to it. show(tab, title, line) sets them.
export function tabTrack(go) {
  const art = h('span', { class: 'vt-tool-art' });
  const title = h('span', { class: 'vt-tool-title', dir: 'auto' });
  const sub = h('span', { class: 'vt-tool-sub' });
  return {
    el: h('button', { type: 'button', class: 'vt-tool-track', 'data-tool': 'go', title: 'Go to the tab', onclick: own(go) },
      art, h('span', { class: 'vt-tool-track-text' }, title, sub)),
    show(tab, name = tab.title, line = siteOf(tab.url)) {
      art.replaceChildren(iconTile(tab));
      title.textContent = name || 'A tab';
      sub.textContent = line;
    },
  };
}

// The tab's volume (issue #115): a slider, the wheel anywhere on the row, and the speaker to mute
// and back. tools: the NotchTools, which know the volume.
export function volumeRow(tools, id) {
  const slider = h('input', { class: 'vt-tool-volume', type: 'range', min: '0', max: '100', step: '1', 'aria-label': 'Volume' });
  const speaker = h('button', { type: 'button', class: 'vt-tool-icon', 'data-tool': 'mute', title: 'Mute', 'aria-label': 'Mute' });
  const show = volume => {
    slider.value = String(Math.round(volume * 100));
    speaker.replaceChildren(icon(volume ? 'speaker' : 'muted'));
  };
  const set = volume => { const done = tools.setVolume(id, volume); if (done != null) show(done); };
  let before = 1;
  speaker.addEventListener('click', own(() => {
    const volume = tools.volumeOf(id);
    if (volume) { before = volume; set(0); } else set(before || 1);
  }));
  slider.addEventListener('input', () => set(Number(slider.value) / 100));
  const row = h('div', { class: 'vt-tool-row vt-tool-volrow' }, speaker, slider);
  row.addEventListener('wheel', e => { e.preventDefault(); set(tools.volumeOf(id) + (e.deltaY < 0 ? STEP : -STEP)); }, { passive: false });
  show(tools.volumeOf(id));
  return row;
}
