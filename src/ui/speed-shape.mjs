// A file on its way, drawn behind its row (issue #363): a tint from the left to where it is now, and
// at the foot of it a line, as high as the file was fast there. The line is faint where it began and
// bright where it is. Of a file nobody saw coming in there is only how far it is.

import { h } from './dom.mjs';

const POINTS = 40;                  // always as many, so that one shape can turn into the next
const FLOOR = 4, RISE = 24;         // of a height of 100: the slowest and what the fastest adds
const SVG = 'http://www.w3.org/2000/svg';
let made = 0;

function svg(tag, attrs, ...children) {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

// Through all the points without a corner.
function curve(points) {
  let d = `M${points[0].join(' ')}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i], middle = (x0 + x1) / 2;
    d += ` C${middle} ${y0} ${middle} ${y1} ${x1} ${y1}`;
  }
  return d;
}

const inTwo = n => Math.round(n * 100) / 100;

// Returns { el, set(trail, part) }: trail is a SpeedTrail, part how far the file is, 0 to 1, or
// null where nobody knows: then the line has the whole width.
export function speedShape() {
  const id = `vt-speed-${++made}`;
  const fade = svg('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 100, y1: 0, y2: 0 },
    svg('stop', { offset: 0, 'stop-color': 'currentColor', 'stop-opacity': 0.12 }), svg('stop', { offset: 1, 'stop-color': 'currentColor' }));
  const area = svg('path', { class: 'vt-speed-area' }), line = svg('path', { class: 'vt-speed-line', stroke: `url(#${id})` });
  const tint = h('span', { class: 'vt-speed-tint' });
  const el = h('span', { class: 'vt-speed', 'aria-hidden': 'true' }, tint,
    svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none' }, svg('defs', {}, fade), area, line));
  return {
    el,
    set(trail, part) {
      const heights = trail?.heights(POINTS) ?? [], known = heights.some(Boolean), end = (part ?? 1) * 100;
      const points = Array.from({ length: POINTS }, (_, i) => [inTwo(i / (POINTS - 1) * end), inTwo(100 - FLOOR - heights[i] * RISE)]);
      const top = curve(points);
      el.toggleAttribute('data-plain', !known);
      line.style.d = `path("${top}")`;
      area.style.d = `path("${top} L${inTwo(end)} 100 L0 100 Z")`;
      fade.setAttribute('x2', Math.max(end, 1));
      tint.style.transform = `translateX(${inTwo(end - 100)}%)`;
      tint.hidden = part === null;
    },
  };
}
