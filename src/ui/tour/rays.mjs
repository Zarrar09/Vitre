// The light of the logo, coming out of the real notch (issue #390): blue, violet and teal, in that
// order. Each ray is drawn once, small and soft, and only ever turned, scaled and faded after that,
// which costs a window next to nothing.

import { h } from '../dom.mjs';

const SIDE = 512;                      // of the drawing, which is shown several times as large
const SOFT = 20;
const ROOT = 64;                       // so far into it they begin, an eighth: tour.css has the same
// Its colour, and between which angles it goes out, as in engine/branding/art/vitre.svg.
const RAYS = [['#4f74ff', -36, -9], ['#8f6bf0', -13, 13], ['#2bb8b4', 9, 36]];
const OPENS = { stiffness: 38, damping: 11 }, FADES = { stiffness: 26, damping: 11 };
const APART_MS = 130;

const at = (angle, far) => [ROOT + Math.cos(angle * Math.PI / 180) * far, SIDE / 2 + Math.sin(angle * Math.PI / 180) * far];

function draw([colour, from, to]) {
  const canvas = h('canvas', { width: SIDE, height: SIDE }), pen = canvas.getContext('2d'), fill = pen.createRadialGradient(ROOT, SIDE / 2, 0, ROOT, SIDE / 2, SIDE * 0.84);
  fill.addColorStop(0, colour);
  fill.addColorStop(0.35, `${colour}b8`);
  fill.addColorStop(1, `${colour}00`);
  pen.filter = `blur(${SOFT}px)`;
  pen.fillStyle = fill;
  pen.beginPath();
  pen.moveTo(ROOT - SOFT / 2, SIDE / 2);
  pen.lineTo(...at(from, SIDE * 1.4));
  pen.lineTo(...at(to, SIDE * 1.4));
  pen.fill();
  return canvas;
}

export class TourRays {
  #motion;
  #rays;
  #next = 0;
  #isOpen = false;

  constructor({ motion }) {
    this.#motion = motion;
    this.#rays = RAYS.map(draw);
    this.el = h('div', { class: 'vt-tour-rays', 'aria-hidden': 'true' }, ...this.#rays);
  }

  // Where they come from: the middle of a box, and whether that is at the right edge.
  from({ x, y, w, h: tall }, isRight) {
    this.el.style.transform = `translate(${x + w / 2}px, ${y + tall / 2}px)${isRight ? ' scaleX(-1)' : ''}`;
  }

  // They fan out, and stay.
  open() {
    if (this.#isOpen) return;
    this.#isOpen = true;
    this.#rays.forEach((ray, i) => {
      ray.style.opacity = '1';
      this.#motion.play(ray, [{ opacity: 0, rotate: `${(1 - i) * 24}deg`, scale: '0.25 0.05' }, { opacity: 1, rotate: '0deg', scale: '1 1' }], { spring: OPENS, delay: i * APART_MS, fill: 'backwards' });
    });
  }

  // They go out over the whole window and are gone.
  shut() {
    if (!this.#isOpen) return;
    this.#isOpen = false;
    for (const ray of this.#rays) {
      ray.style.opacity = '0';
      this.#motion.play(ray, [{ opacity: 1, scale: '1 1' }, { opacity: 0, scale: '1.5 1.7' }], { spring: OPENS });
    }
  }

  // One of them, for a moment: something was done.
  glance() {
    if (this.#isOpen || this.#motion.effective !== 'full') return;
    const turn = this.#next++ % RAYS.length, by = [16, -14, -16][turn];
    this.#motion.play(this.#rays[turn], [{ opacity: 0, rotate: `${by}deg`, scale: '0.5 0.5' }, { opacity: 0.62, offset: 0.4 }, { opacity: 0, rotate: '0deg', scale: '1.15 1.25' }], { spring: FADES });
  }
}
