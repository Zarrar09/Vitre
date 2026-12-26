// Small pieces of coloured glass that fly up from the middle of something and come down again, over
// all that is there. With motion turned down there are none.

import { h } from './dom.mjs';

const PIECES = 28, LASTS_MS = 1900;
const COLOURS = ['var(--vt-accent)', '#30b0c7', '#ff9f0a', '#ff375f', '#34c759'];

// from: what they come from. root: Vitre's layer. random() is 0 to 1.
export async function confetti(from, { root, motion, random = Math.random }) {
  if (motion.effective !== 'full') return;
  const { left, top, width, height } = from.getBoundingClientRect();
  const layer = h('span', { class: 'vt-confetti', 'aria-hidden': 'true', style: { left: `${left + width / 2}px`, top: `${top + height / 2}px` } });
  root.append(layer);
  const flights = Array.from({ length: PIECES }, (_, i) => {
    const piece = h('span', { style: { background: COLOURS[i % COLOURS.length], width: `${5 + i % 4}px`, height: `${8 + i % 5}px` } });
    layer.append(piece);
    const across = (random() * 2 - 1) * 170, up = 40 + random() * 70, turn = (random() * 2 - 1) * 540;
    const at = (x, y, part) => `translate(${x}px, ${y}px) rotate(${turn * part}deg)`;
    return piece.animate([
      { transform: at(0, 0, 0), opacity: 0, easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)' },
      { opacity: 0.95, offset: 0.08 },
      { transform: at(across * 0.8, -up, 0.45), opacity: 0.95, offset: 0.34, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)' },
      { transform: at(across, 150 + random() * 90, 1), opacity: 0 },
    ], { duration: (LASTS_MS + random() * 500) / (motion.speed || 1), delay: random() * 90, fill: 'both' });
  });
  await Promise.allSettled(flights.map(flight => flight.finished));
  layer.remove();
}
