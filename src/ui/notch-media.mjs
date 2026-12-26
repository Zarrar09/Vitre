// The notch's card for what a tab plays (issue #115): go to it, previous, play or pause, next, its
// volume, pin it to the notch or close it. Kept in step with the tab by update().

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { cardButton, cardHead, own, tabTrack, volumeRow } from './notch-tab-parts.mjs';

const SOON_MS = 180;   // what a button did shows once the page has done it

// told(action): what the card had the tab do.
export function mediaCard({ tools, tabs, model, id, close, told }) {
  const head = cardHead('play', 'Media');
  if (!id || !model.get(id)) return { el: h('div', { class: 'vt-tool vt-tool-media' }, head, h('div', { class: 'vt-tool-sub vt-tool-empty', text: 'Nothing is playing.' })), update() {} };
  // Paused, or muted where the page's sound could not be paused. The page's media state
  // knows first; the tab's sound mark lags a few seconds behind it.
  const paused = (t, info = tabs.mediaInfo?.(id)) => !!t?.muted || (typeof info?.playing === 'boolean' ? !info.playing : !t?.audible);
  let soon = 0;
  const lookAgain = () => { clearTimeout(soon); soon = setTimeout(() => update(), SOON_MS); };
  const press = action => { tabs.mediaAction?.(id, action); told(action); lookAgain(); };
  const round = (name, label, fn) => h('button', { type: 'button', class: 'vt-tool-round', 'data-tool': name, title: label, 'aria-label': label, onclick: own(fn) }, icon(name));
  const toggle = round('pause', 'Pause', () => press(paused(model.get(id)) ? 'play' : 'pause'));
  // A video can go on in a small window of its own (issue #230).
  const video = h('button', { type: 'button', class: 'vt-tool-icon', 'data-tool': 'video', hidden: true, onclick: own(() => { tabs.moveVideo(id); lookAgain(); }) });
  head.append(video);
  const pin = cardButton('notch', '', () => { const t = model.get(id); if (t) tabs.setNotch?.(id, !(t.notch > 0)); });
  const track = tabTrack(() => { tabs.activate(id); close(); });
  const el = h('div', { class: 'vt-tool vt-tool-media' }, head, track.el,
    h('div', { class: 'vt-tool-row vt-tool-transport' }, round('previous', 'Previous', () => press('previous')), toggle, round('next', 'Next', () => press('next'))),
    tabs.canSetVolume ? volumeRow(tools, id) : null,
    h('div', { class: 'vt-tool-row vt-tool-tabrow' },
      tabs.setNotch ? pin : null,
      cardButton('close', 'Close tab', () => { tabs.close(id); close(); }, ' vt-tool-danger')));
  let shown = '';
  const update = () => {
    const tab = model.get(id);
    if (!tab) { close(); return; }
    const info = tabs.mediaInfo?.(id) ?? null;
    const stopped = paused(tab, info);
    const place = tabs.videoPlace?.(id) ?? null;
    const key = [tab.icon, tab.title, stopped, tab.notch > 0, info?.title, info?.artist, place].join('|');
    if (key === shown) return;
    shown = key;
    track.show(tab, info?.title || tab.title, info?.artist || undefined);
    toggle.replaceChildren(icon(stopped ? 'play' : 'pause'));
    toggle.dataset.tool = stopped ? 'play' : 'pause';
    toggle.title = stopped ? 'Play' : 'Pause';
    toggle.setAttribute('aria-label', toggle.title);
    video.hidden = !place;
    video.title = place === 'window' ? 'Put the video back in its page' : 'Watch the video in a small window';
    video.setAttribute('aria-label', video.title);
    video.replaceChildren(icon(place === 'window' ? 'videoBack' : 'videoOut'));
    pin.firstElementChild.textContent = tab.notch > 0 ? 'Take off the notch' : 'Pin to the notch';
  };
  update();
  return { el, update, dispose: () => clearTimeout(soon) };
}
