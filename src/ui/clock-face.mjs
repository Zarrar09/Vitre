// The time as Vitre draws it (issue #353): numerals of its own, one round line each like a bent tube
// of glass, or a small face with two hands. Both are in the colour of the text and as tall as it
// says (clock-face.css), and both have the time as text for who listens to it.

import { h } from './dom.mjs';

const SVG = 'http://www.w3.org/2000/svg';
const TALL = 18;
// Each with how wide it is, on a grid 18 high.
const SIGNS = {
  0: [12, 'M6 2a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4Z'],
  1: [12, 'M3.4 4.6 6.9 2v14'],
  2: [12, 'M2.2 5.7A3.8 3.8 0 0 1 9.8 5.8c0 2.5-1.7 3.8-3.6 5.8L2.2 16H10'],
  3: [12, 'M2.6 4.5A3.6 3.6 0 0 1 9.4 5.4 3.3 3.3 0 0 1 6 8.6a3.7 3.7 0 1 1-3.9 4.5'],
  4: [12, 'M7.6 16V2L1.8 11.9H10.4'],
  5: [12, 'M9.4 2H3.5L2.8 8.4C3.7 7.6 4.8 7.2 6 7.2a4.2 4.4 0 1 1-3.9 6'],
  6: [12, 'M7.8 2C4.4 4.4 2 7.9 2 11.8A4 4.2 0 1 0 6 7.6C4 7.6 2.4 9 2 11.2'],
  7: [12, 'M2 2H10L5 16'],
  8: [12, 'M6 8.5A3.25 3.25 0 1 1 6 2a3.25 3.25 0 0 1 0 6.5ZM6 8.5A3.75 3.75 0 1 0 6 16 3.75 3.75 0 0 0 6 8.5Z'],
  9: [12, 'M4.2 16C7.6 13.6 10 10.1 10 6.2A4 4.2 0 1 0 6 10.4C8 10.4 9.6 9 10 6.8'],
  ':': [6, 'M3 6.4v.01M3 12v.01'],
};

function drawing(viewBox, ...parts) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  for (const [name, attributes] of parts) {
    const el = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    svg.append(el);
  }
  return svg;
}

// One sign, or as it is in the font for what there is no drawing of, such as "PM".
function signOf(char) {
  const [wide, d] = SIGNS[char] ?? [];
  return d ? drawing(`0 0 ${wide} ${TALL}`, ['path', { d }]) : h('span', { class: 'vt-numerals-word', 'aria-hidden': 'true', text: char });
}

// ---- Numerals

export function numerals(text = '') {
  const el = h('span', { class: 'vt-numerals' }, h('span', { class: 'vt-numerals-said' }));
  setNumerals(el, text);
  return el;
}

// Draws only the signs that are other ones now.
export function setNumerals(el, text) {
  const said = el.firstElementChild, before = said.textContent;
  if (before === text) return;
  said.textContent = text;
  const signs = [...el.children].slice(1), now = [...text];
  el.replaceChildren(said, ...now.map((char, i) => (signs[i] && before[i] === char ? signs[i] : signOf(char))));
}

// ---- Hands

const TICKS = Array.from({ length: 12 }, (_, i) => ['path', { class: 'vt-hands-tick', d: 'M50 6v5', transform: `rotate(${i * 30} 50 50)` }]);

// ticks: with the hours marked, for a large one.
export function hands({ ticks = false } = {}) {
  return h('span', { class: 'vt-hands' }, h('span', { class: 'vt-numerals-said' }),
    drawing('0 0 100 100', ['circle', { class: 'vt-hands-rim', cx: 50, cy: 50, r: 46 }], ...(ticks ? TICKS : []),
      ['path', { class: 'vt-hands-minute', d: 'M50 50V19' }], ['path', { class: 'vt-hands-hour', d: 'M50 50V28' }], ['circle', { class: 'vt-hands-pin', cx: 50, cy: 50, r: 5 }]));
}

// time: as clockFace() in core/notch-tools.mjs gives it.
export function setHands(el, { hour, minute, turns }) {
  el.firstElementChild.textContent = `${hour}:${minute}`;
  for (const name of ['hour', 'minute']) el.querySelector(`.vt-hands-${name}`).setAttribute('transform', `rotate(${turns[name]} 50 50)`);
}

// ---- The clock on the notch: hours over minutes, or the hands

export function clockPart(time) {
  if (!time) return null;
  const el = h('span', { class: 'vt-island-clock', 'data-shared': 'clock' }, ...(time.face === 'hands' ? [hands()] : [numerals(), numerals()]));
  tellClock(el, time);
  return el;
}

export function tellClock(el, time) {
  const [first, second] = el.children;
  if (!second) { setHands(first, time); return; }
  setNumerals(first, time.hour);
  setNumerals(second, time.minute);
}
