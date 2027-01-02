// How the notch looks in each of its states (src/core/island-state.mjs). To add one, give it a
// rule there and an object here. s is the state with what it is about, s.clock the time, or null
// with the clock off, s.pins the tabs pinned to the notch as pinsPart takes them, and s.isPrivate
// whether the window is private. Each has:
//   parts(s)          its elements, at the size and place they end up in
//   title             what a pointer and a screen reader are told: text, or a function of s
//   look(s)           optional: what the drawing depends on; while it is the same nothing is done
//   update(body, s)   optional: puts a new look into the elements that are there, so a ring
//                     sweeps on instead of being drawn again; false when it could not
//   under             optional: the selector of what to keep under the pointer when the column
//                     opens from this state, so the music it came for is right there (issue #161)
// The open column has the same shape and is a class of its own (island-column.mjs).

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { compactTime } from '../core/notch-tools.mjs';
import { usesOf } from '../core/in-use.mjs';
import { clockPart, setNumerals } from './clock-face.mjs';
import { arc, downloaded, downloading, islandClock, meter, openedTile, percent, pinsPart, playingTile, rim, ring, sweep, timePart } from './island-parts.mjs';

const span = (name, ...children) => h('span', { class: name }, ...children);
const setTime = (body, text) => setNumerals(body.querySelector('.vt-island-time > .vt-numerals'), text);

const partLeft = s => (s.length ? s.remaining / s.length : 0);
// Shows what is there for a moment for as long again.
const again = el => { for (const a of el.getAnimations?.() ?? []) a.currentTime = 0; };
const elapsed = s => { const { value, unit } = compactTime(s.elapsed); return `${value}${unit}`; };

const DOWNLOADS = '[data-widget="downloads"]';
// What lasts has the pinned tabs above it and the time under it. A private window has its mask
// over all of that, whatever else the notch is about.
const head = s => [s.isPrivate ? span('vt-island-mask', icon('private')) : null, pinsPart(s)];
const between = (s, ...parts) => [...head(s), ...parts, clockPart(s.clock)];
const pinned = (s, tab) => s.pins.some(t => t.id === tab.id);

export const ISLAND_STATES = {
  rest: {
    title: s => (s.isPrivate ? 'Private window. Show tabs' : 'Show tabs'),
    parts: s => between(s),
  },
  loading: {
    title: 'Show tabs',
    parts: s => [rim(), ...between(s)],
  },
  // The tile and the meter are the tab's controls here too: a click opens them and the wheel sets
  // the volume. In a call they are the call's. A pinned tab has its icon above already.
  playing: {
    title: s => `${s.playing.title || 'A tab'} is playing`,
    look: s => `${s.playing.id}|${s.playing.icon}|${s.count}|${s.fresh}|${s.playing.sharing}|${pinned(s, s.playing)}`,
    parts: s => between(s,
      s.fresh ? downloaded() : null,
      h('span', { class: 'vt-island-now', 'data-act': usesOf(s.playing).length ? 'use' : 'media', 'data-tab': s.playing.id },
        ...(pinned(s, s.playing) ? [meter()] : playingTile(s.playing)), s.count > 1 ? h('span', { class: 'vt-island-count', text: `+${s.count - 1}` }) : null)),
    under: '.vt-island-now, [data-act="media"], [data-act="use"]',
  },
  download: {
    title: 'Downloading',
    look: s => (s.progress === null ? '' : percent(s.progress)),
    parts: s => between(s, downloading(s.progress)),
    update: (body, s) => s.progress !== null && sweep(body, s.progress),
    under: DOWNLOADS,
  },
  done: {
    title: 'Downloaded',
    parts: s => between(s, downloaded()),
    under: DOWNLOADS,
  },
  saved: {
    title: 'Bookmarked',
    parts: () => [span('vt-island-tick', icon('starFilled'))],
  },
  copied: {
    title: 'Screenshot copied',
    parts: () => [span('vt-island-tick', icon('photo'))],
  },
  zoom: {
    title: s => `The page is at ${s.percent}%. Click for the usual size.`,
    look: s => s.percent,
    parts: s => [span('vt-island-zoom', icon('zoom'), h('span', { class: 'vt-island-part', text: `${s.percent}%` }))],
    update(body, s) {
      body.querySelector('.vt-island-part').textContent = `${s.percent}%`;
      again(body.querySelector('.vt-island-zoom'));
      return true;
    },
  },
  // It comes in from the page and leaves to the edge, where the sidebar with the tab is.
  opened: {
    title: s => `${s.tab.title || 'A tab'} was opened behind this page. Click to go there.`,
    look: s => `${s.tab.id}|${s.tab.icon}|${s.count}`,
    parts: s => [h('span', { class: 'vt-island-opened', 'data-tab': s.tab.id }, openedTile(s.tab, s.count)), clockPart(s.clock)],
    update(body, s) {
      const sign = body.querySelector('.vt-island-opened');
      if (sign.dataset.tab !== s.tab.id) again(sign);        // one more; the icon of the same comes later
      sign.dataset.tab = s.tab.id;
      sign.replaceChildren(...openedTile(s.tab, s.count));
      return true;
    },
  },
  alarm: {
    title: 'Time is up. Click to dismiss.',
    parts: () => [span('vt-island-bell', icon('hourglass')), timePart('0:00'), span('vt-island-dismiss', icon('close'))],
  },
  // The time left, as a clock reads it (4:32), like the island on a phone.
  timer: {
    title: 'Timer running',
    look: s => `${islandClock(s.remaining)}|${arc(partLeft(s))}`,
    parts: s => [...head(s), ...ring(partLeft(s), icon('hourglass'), islandClock(s.remaining))],
    update(body, s) {
      setTime(body, islandClock(s.remaining));
      body.querySelector('.vt-island-arc').setAttribute('stroke-dasharray', arc(partLeft(s)));
      return true;
    },
  },
  stopwatch: {
    title: 'Stopwatch running',
    look: elapsed,
    parts: s => [...head(s), span('vt-island-watch', icon('timer')), timePart(elapsed(s))],
    update(body, s) { setTime(body, elapsed(s)); return true; },
  },
};
