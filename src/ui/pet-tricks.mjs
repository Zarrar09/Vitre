// How the pets' tricks look (issue #382), as data: what moves, and where to in the course of it. A trick
// is one stretch of time in which a few parts move at once, so it can be cut short at any point.
//
// To add one: write it here and name it in src/core/pet-growth.mjs. It is a function of
//   way    1 when the pet faces right, -1 to the left
//   from   where it stands, and
//   to     where it ends up, in pixels from the middle of its place; the same without `far`
//   food   the picture of what it eats
// and gives { ms, walker, body, sheet, things }. The walker carries all of it along its place, the body
// is what jumps and turns, and the sheet is only the picture, which goes out of sight below the feet.
// Each is a list of keyframes. things are { picture, frames, ms, delay }, which start at its middle.
//
// `far` on a trick is how many pixels it goes, where there is room.

import { DROP, SPARKS } from './pet-sprites.mjs';
import { POSES } from './pet-sheet.mjs';

const UP = 'cubic-bezier(0.2, 0.8, 0.4, 1)', DOWN = 'cubic-bezier(0.6, 0, 0.8, 0.2)';   // as things thrown up slow down, and fall
const MIDDLE = '50% 56%';                                                               // of the pet, which it turns round

// The picture of a pose, by moving the sheet that has all of them.
export const pose = name => `translateX(${(-100 / POSES.length) * POSES.indexOf(name)}%)`;
// Poses one after the other, each held: [name, until], until from 0 to 1.
export const poses = (...list) => list.flatMap(([name, until], i) => [{ transform: pose(name), offset: i ? list[i - 1][1] : 0 }, { transform: pose(name), offset: until }]);
const across = x => `translateX(${x}px)`;
// Stays at `from` until one point of the time and is at `to` from another, on its way between them.
const goes = (from, to, start, end) => [{ transform: across(from), offset: 0 }, { transform: across(from), offset: start }, { transform: across(to), offset: end }, { transform: across(to), offset: 1 }];
const jump = (height, start, end) => [
  { translate: '0 0', offset: 0 }, { translate: '0 0', offset: start, easing: UP },
  { translate: `0 ${-height}px`, offset: (start + end) / 2, easing: DOWN }, { translate: '0 0', offset: end }, { translate: '0 0', offset: 1 },
];
const flies = (x, y, turn = 0) => [
  { transform: 'translate(0, 0) scale(0.6)', opacity: 0 }, { transform: `translate(${x * 0.55}px, ${y}px) scale(1)`, opacity: 1, offset: 0.4, easing: DOWN },
  { transform: `translate(${x}px, ${y * 0.1}px) rotate(${turn}deg)`, opacity: 0 },
];
const rises = (x, y) => [
  { transform: `translate(${x}px, 6px) scale(0.3)`, opacity: 0 }, { transform: `translate(${x * 1.2}px, ${y * 0.4}px) scale(1)`, opacity: 1, offset: 0.35 },
  { transform: `translate(${x * 1.5}px, ${y}px) scale(0.6)`, opacity: 0 },
];

export const PERFORMED = {
  // Twice round, and a little hop to end with.
  spin: () => ({
    ms: 1100,
    body: [
      { scale: '1 1', translate: '0 0', offset: 0, easing: 'ease-in' }, { scale: '-1 1', offset: 0.18 }, { scale: '1 1', offset: 0.34 }, { scale: '-1 1', offset: 0.5 },
      { scale: '1 1', translate: '0 0', offset: 0.68, easing: UP }, { scale: '1 1', translate: '0 -7px', offset: 0.84, easing: DOWN }, { scale: '1 1', translate: '0 0', offset: 1 },
    ],
  }),

  // Its food goes up, and the pet jumps for it.
  catch: ({ way, food }) => ({
    ms: 1700,
    body: [...jump(12, 0.34, 0.56)],
    sheet: poses(['stand', 0.6], ['blink', 0.68], ['stand', 0.76], ['blink', 0.84], ['stand', 1]),
    things: [{ picture: food, ms: 780, frames: [
      { transform: `translate(${way * 13}px, 4px)`, opacity: 1, easing: UP }, { transform: `translate(${way * 11}px, -36px)`, opacity: 1, offset: 0.55, easing: DOWN }, { transform: `translate(${way * 8}px, -13px)`, opacity: 1 },
    ] }],
  }),

  // Over and over along the ground.
  roll: Object.assign(({ way, from, to }) => ({
    ms: 1000,
    walker: goes(from, to, 0.12, 0.82),
    body: [
      { rotate: '0deg', scale: '1 1', transformOrigin: MIDDLE, offset: 0 }, { rotate: '0deg', scale: '1.06 0.86', transformOrigin: MIDDLE, offset: 0.12 }, { scale: '1 1', transformOrigin: MIDDLE, offset: 0.22 },
      { rotate: `${way * 360}deg`, scale: '1 1', transformOrigin: MIDDLE, offset: 0.82 }, { rotate: `${way * 360}deg`, transformOrigin: MIDDLE, offset: 1 },
    ],
    sheet: poses(['blink', 0.82], ['stand', 1]),
  }), { far: 34 }),

  // High up, and over in the air.
  flip: ({ way }) => ({
    ms: 1000,
    body: [
      { translate: '0 0', rotate: '0deg', scale: '1 1', transformOrigin: MIDDLE, offset: 0 }, { translate: '0 2px', rotate: '0deg', scale: '1.1 0.8', transformOrigin: MIDDLE, offset: 0.2, easing: UP },
      { translate: '0 -28px', rotate: `${way * 190}deg`, scale: '1 1', transformOrigin: MIDDLE, offset: 0.52, easing: DOWN }, { translate: '0 0', rotate: `${way * 360}deg`, scale: '1 1', transformOrigin: MIDDLE, offset: 0.82 },
      { translate: '0 2px', rotate: `${way * 360}deg`, scale: '1.12 0.8', transformOrigin: MIDDLE, offset: 0.89 }, { translate: '0 0', rotate: `${way * 360}deg`, scale: '1 1', transformOrigin: MIDDLE, offset: 1 },
    ],
  }),

  // Down low, a wiggle, and off.
  pounce: Object.assign(({ from, to }) => ({
    ms: 1500,
    walker: goes(from, to, 0.62, 0.82),
    body: [
      { translate: '0 0', scale: '1 1', offset: 0 }, { translate: '0 0', scale: '1.12 0.72', offset: 0.14 },
      ...[0.24, 0.32, 0.4, 0.48].map((offset, i) => ({ translate: `${i % 2 ? 1.5 : -1.5}px 0`, scale: '1.12 0.72', offset })),
      { translate: '0 0', scale: '1.14 0.66', offset: 0.6, easing: UP }, { translate: '0 -17px', scale: '0.94 1.08', offset: 0.72, easing: DOWN },
      { translate: '0 0', scale: '1.12 0.78', offset: 0.84 }, { translate: '0 0', scale: '1 1', offset: 1 },
    ],
    sheet: poses(['stand', 0.6], ['step', 0.84], ['stand', 1]),
  }), { far: 34 }),

  // As after a bath.
  shake: () => ({
    ms: 1300,
    body: [{ rotate: '0deg', offset: 0 }, ...Array.from({ length: 10 }, (_, i) => ({ rotate: `${i % 2 ? 9 : -9}deg`, scale: '1.04 0.96', offset: 0.1 + i * 0.07 })), { rotate: '0deg', scale: '1 1', offset: 0.84 }, { rotate: '0deg', offset: 1 }],
    sheet: poses(['blink', 0.84], ['stand', 1]),
    things: [[-26, -16, 0.12], [25, -20, 0.18], [-19, -26, 0.32], [28, -12, 0.4], [-28, -10, 0.5], [18, -27, 0.56]].map(([x, y, delay]) => ({ picture: DROP, ms: 560, delay: delay * 1300, frames: flies(x, y, x * 3) })),
  }),

  // A jump, and it is gone into the notch. It comes up again somewhere else.
  dive: Object.assign(({ from, to }) => ({
    ms: 2100,
    walker: goes(from, to, 0.45, 0.451),
    body: [
      { translate: '0 0', scale: '1 1', offset: 0 }, { translate: '0 0', scale: '1.1 0.8', offset: 0.09, easing: UP }, { translate: '0 -18px', scale: '0.94 1.08', offset: 0.2, easing: DOWN }, { translate: '0 0', scale: '1 1', offset: 0.3 },
      { translate: '0 0', offset: 0.68, easing: UP }, { translate: '0 -9px', offset: 0.78, easing: DOWN }, { translate: '0 0', scale: '1 1', offset: 0.88 }, { translate: '0 0', scale: '1 1', offset: 1 },
    ],
    sheet: [{ translate: '0 0', offset: 0 }, { translate: '0 0', offset: 0.27, easing: 'ease-in' }, { translate: '0 105%', offset: 0.36 }, { translate: '0 105%', offset: 0.62, easing: UP }, { translate: '0 0', offset: 0.72 }, { translate: '0 0', offset: 1 }],
  }), { far: 34 }),

  // Light comes off it.
  sparkle: () => ({
    ms: 1900,
    body: [...jump(8, 0.1, 0.5)],
    sheet: poses(['stand', 0.2], ['blink', 0.7], ['stand', 1]),
    things: [[-14, -26], [12, -32], [2, -38], [-20, -14], [18, -18], [-5, -34], [9, -24]].map(([x, y], i) => ({ picture: SPARKS[i % SPARKS.length], ms: 900, delay: 120 + i * 130, frames: rises(x, y) })),
  }),

  // As far as a frog can.
  leap: Object.assign(({ from, to }) => ({
    ms: 1300,
    walker: goes(from, to, 0.26, 0.78),
    body: [
      { translate: '0 0', scale: '1 1', offset: 0 }, { translate: '0 0', scale: '1.2 0.6', offset: 0.24, easing: UP }, { translate: '0 -34px', scale: '0.9 1.12', offset: 0.52, easing: DOWN },
      { translate: '0 0', scale: '0.96 1.04', offset: 0.78 }, { translate: '0 0', scale: '1.2 0.66', offset: 0.86 }, { translate: '0 0', scale: '1 1', offset: 1 },
    ],
  }), { far: 44 }),

  // There, not there, and there again.
  vanish: Object.assign(({ from, to }) => ({
    ms: 2200,
    walker: goes(from, to, 0.5, 0.501),
    body: [
      { translate: '0 0', opacity: 1, scale: '1 1', offset: 0 }, { translate: '0 -5px', opacity: 1, scale: '1 1', offset: 0.16 }, { translate: '0 -12px', opacity: 0, scale: '1.25 1.25', offset: 0.36 },
      { translate: '0 -12px', opacity: 0, scale: '0.7 0.7', offset: 0.6 }, { translate: '0 -5px', opacity: 1, scale: '1 1', offset: 0.8 }, { translate: '0 0', opacity: 1, scale: '1 1', offset: 1 },
    ],
  }), { far: 34 }),
};
