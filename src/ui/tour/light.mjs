// The light on what the tour is about: the rest of the window goes a little darker, and a ring around
// it calls until it was used. It closes in on each thing, and follows one that grows.

import { h } from '../dom.mjs';
import { Follower } from '../../core/follow.mjs';

const ROOM = 8;       // between the thing and the ring
const CLOSES_IN = [{ inset: '-90px', opacity: 0 }, { inset: '0px', opacity: 1 }], SLOWLY = { stiffness: 90, damping: 17 };

export class TourLight {
  #follower = new Follower({ stiffness: 210, damping: 26 });
  #motion;
  #lit = false;

  constructor({ motion }) {
    this.#motion = motion;
    this.ring = h('b');
    this.el = h('div', { class: 'vt-tour-light', 'aria-hidden': 'true' }, this.ring, h('i'));
  }

  // One frame. target: { x, y, w, h, r }, r how round it is, or null for none. glides: whether it moves
  // there, or is there. shades: whether the rest of the window goes darker.
  step(target, { ms, glides, shades }) {
    this.el.toggleAttribute('data-ring', !shades);
    if (!!target !== this.#lit) {
      this.#lit = !!target;
      this.el.toggleAttribute('data-on', this.#lit);
      // It closes in on where it is wanted, so that the eye goes there too.
      if (target) {
        this.#follower.jump(around(target));
        this.#motion.play(this.ring, CLOSES_IN, { spring: SLOWLY });
      }
    }
    if (!target) return;
    const { x, y, w, h: tall, r } = glides ? this.#follower.step(around(target), ms) : this.#follower.jump(around(target));
    Object.assign(this.el.style, { transform: `translate(${x}px, ${y}px)`, width: `${w}px`, height: `${tall}px`, borderRadius: `${r}px` });
  }

  // It was found: the ring lets go.
  set found(on) { this.el.toggleAttribute('data-found', on); }
}

function around({ x, y, w, h: tall, r = 14 }) {
  const wide = w + 2 * ROOM, high = tall + 2 * ROOM;
  return { x: x - ROOM, y: y - ROOM, w: wide, h: high, r: Math.min(r + ROOM, wide / 2, high / 2) };
}
