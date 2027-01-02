// What the notch's states (island-states.mjs) and its open column (island-column.mjs) are drawn
// with: the ring of a timer or a download, a playing tab and its meter. The time is drawn by
// clock-face.mjs.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { clockText } from '../core/notch-tools.mjs';
import { numerals } from './clock-face.mjs';
import { iconTile } from './site-icon.mjs';

// The time left on the resting island: m:ss, or h:mm past an hour.
export function islandClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  if (total >= 3600) { const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60); return `${h}:${String(m).padStart(2, '0')}h`; }
  return clockText(ms, { ceil: true });
}

// A playing tab's icon and what sits under it.
export function playingTile(tab, under = meter()) {
  const tile = iconTile(tab);
  tile.dataset.shared = `playing:${tab.id}`;
  return [tile, under];
}

// The tabs pinned to the notch, on it at rest: in the order and with the marks they have in the open
// column, so that they only move apart as it opens (issue #331).
export function pinsPart({ pins, activeId, news }) {
  return h('span', { class: 'vt-island-pins' }, ...pins.map(tab => {
    const tile = pinnedTile(tab);
    if (news.has(tab.id)) tile.append(newsPart());   // on the icon, which it goes along with
    return h('span', { class: `vt-island-pin${tab.id === activeId ? ' vt-on' : ''}`, 'data-act': 'tab', 'data-tab': tab.id }, tile);
  }));
}

export function pinnedTile(tab) {
  const tile = iconTile(tab);
  tile.dataset.shared = `pin:${tab.id}`;
  return tile;
}

// Something new came in at a tab. With a number it says how much.
export const newsPart = (count = 0) => h('span', { class: 'vt-island-news', text: count ? (count > 99 ? '99+' : String(count)) : '' });

// A page that loads: a light that runs round the pill.
export function rim() {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), light = document.createElementNS(NS, 'rect');
  svg.setAttribute('class', 'vt-island-rim');
  light.setAttribute('class', 'vt-island-fill');
  light.setAttribute('pathLength', '100');
  svg.append(light);
  return svg;
}

// The icon of a tab that was just opened behind the page, with how many were.
export function openedTile(tab, count) {
  return [iconTile(tab), h('span', { class: 'vt-island-added' }, count > 1 ? `${count}` : icon('plus'))];
}

export function meter() {
  return h('span', { class: 'vt-island-meter' }, h('span'), h('span'), h('span'), h('span'));
}

export const RADIUS = 15;
const RING = 2 * Math.PI * RADIUS;
export const arc = part => `${(Math.max(0, Math.min(1, part)) * RING).toFixed(1)} ${RING.toFixed(1)}`;

// A ring for the progress around a glyph, with a short text under it; with no size known, the
// ring turns.
export function ring(progress, glyph, text) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 34 34');
  svg.setAttribute('class', progress === null ? 'vt-island-ring vt-island-spin' : 'vt-island-ring');
  const circle = (cls, dash) => {
    const circle = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: 17, cy: 17, r: RADIUS, class: cls })) circle.setAttribute(k, v);
    if (dash) circle.setAttribute('stroke-dasharray', dash);
    return circle;
  };
  svg.append(circle('vt-island-track'), circle('vt-island-arc', arc(progress ?? 0.25)));
  const out = [h('span', { class: 'vt-island-dial' }, svg, glyph)];
  if (text) out.push(timePart(text));
  return out;
}

// How long a timer has left or a stopwatch has run.
export const timePart = text => h('span', { class: 'vt-island-time' }, numerals(text));

// A download as a phone shows one: a blue ring around how much is done, then a green one
// around a tick (issue #161).
export function downloading(progress) {
  const [dial] = ring(progress, progress === null ? icon('download') : h('span', { class: 'vt-island-part', text: percent(progress) }), '');
  dial.classList.add('vt-island-load');
  return dial;
}

export function downloaded() {
  const [dial] = ring(1, icon('check'), '');
  dial.classList.add('vt-island-load', 'vt-island-loaded');
  return dial;
}

export const percent = part => String(Math.min(99, Math.floor(part * 100)));

// How a ring goes on by that many pixels: in steps too small to see. In each of them the whole window is
// drawn again, which without them would be in every frame (issue #453).
const glide = far => `steps(${Math.max(1, Math.ceil(Math.abs(far) * 4))})`;

// Sets a ring and its number to a part done; false when it has no number.
export function sweep(el, part) {
  const text = el.querySelector('.vt-island-part');
  if (!text) return false;
  text.textContent = percent(part);
  const line = el.querySelector('.vt-island-arc'), was = parseFloat(line.getAttribute('stroke-dasharray'));
  line.style.transitionTimingFunction = glide(part * RING - was);
  line.setAttribute('stroke-dasharray', arc(part));
  return true;
}

// Sets a downloads button to what the downloads do: the ring while one runs, and the green tick
// for a finished file that was not looked at yet. The button stays the same, so the ring runs on.
export function markDownloads(button, { active = 0, progress = null, fresh = false }) {
  const shows = active > 0 ? (progress === null ? 'unknown' : 'busy') : fresh ? 'fresh' : 'none';
  if (shows === 'busy' && button.dataset.download === shows) { sweep(button, progress); return; }
  if (button.dataset.download === shows) return;
  button.dataset.download = shows;
  button.replaceChildren(shows === 'none' ? icon('download') : shows === 'fresh' ? downloaded() : downloading(progress));
}
