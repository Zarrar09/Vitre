// How what floats over the page goes away (FloatingPanel, FloatingWindow, Popover): it shrinks and
// fades. It takes no presses on the way out, they are for what is under it (.vt-closing, glass.css).

const FRAMES = [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.9)' }];

export class Leaving {
  #el; #motion;
  #run = null;   // the animation, while it is on its way out

  constructor(el, motion) {
    this.#el = el;
    this.#motion = motion;
  }

  // gone(): called when it is off the screen, at once when nothing moves. Resolves then too, or
  // when it was called back.
  async start(gone = null) {
    this.#el.classList.add('vt-closing');
    this.#run = this.#el.hidden ? null : this.#motion.play(this.#el, FRAMES, { spring: 'snappy', speed: 1.8 });
    if (this.#run) try { await this.#run.finished; } catch { return; }
    this.stop();
    this.#el.hidden = true;
    gone?.();
  }

  // Called back: it is wanted again, or done with for good.
  stop() {
    this.#run?.cancel();
    this.#run = null;
    this.#el.classList.remove('vt-closing');
  }
}
