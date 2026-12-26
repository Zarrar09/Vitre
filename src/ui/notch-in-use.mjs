// The camera, microphone and screen in use (issue #240), as the notch and the sidebar tell of it:
// a small light on the notch as on a phone, a sign for each, and the notch's card for the tab
// that uses them, with a way to it and a button that ends it.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { lightsFor, usesOf, usesText } from '../core/in-use.mjs';
import { cardButton, cardHead, tabTrack, volumeRow } from './notch-tab-parts.mjs';

export const USE_ICONS = { camera: 'video', microphone: 'microphone', screen: 'screen' };

const capital = text => text[0].toUpperCase() + text.slice(1);
export const inUseText = uses => `${capital(usesText(uses))} in use`;
export const stopText = uses => `Stop the ${usesText(uses)}`;

// The notch's title says what they mean.
export function lightsPart(uses) {
  if (!uses.length) return null;
  return h('span', { class: 'vt-island-lights', 'data-shared': 'lights', 'aria-hidden': 'true' },
    ...lightsFor(uses).map(use => h('span', { 'data-use': use })));
}

export function usesPart(uses) {
  return h('span', { class: 'vt-island-uses' }, ...uses.map(use => h('span', { 'data-use': use }, icon(USE_ICONS[use]))));
}

export function inUseCard({ tools, tabs, model, id, close }) {
  const head = cardHead('video', '');
  const track = tabTrack(() => { tabs.activate(id); close(); });
  const stop = cardButton('stop', 'Stop', () => { tabs.stopSharing(id); close(); }, ' vt-tool-danger');
  const el = h('div', { class: 'vt-tool vt-tool-use' }, head, track.el,
    tabs.canSetVolume && model.get(id)?.audible ? volumeRow(tools, id) : null,
    h('div', { class: 'vt-tool-row vt-tool-tabrow' },
      tabs.stopSharing ? stop : null,
      cardButton('close', 'Close tab', () => { tabs.close(id); close(); })));
  let shown = '';
  const update = () => {
    const tab = model.get(id), uses = tab ? usesOf(tab) : [];
    if (!uses.length) { close(); return; }
    const key = [tab.icon, tab.title, uses].join('|');
    if (key === shown) return;
    shown = key;
    head.dataset.use = lightsFor(uses)[0];
    head.replaceChildren(icon(USE_ICONS[uses[0]]), h('span', { text: inUseText(uses) }));
    track.show(tab);
    stop.title = `${stopText(uses)}. The site has to ask before it can go on.`;
  };
  update();
  return { el, update };
}
