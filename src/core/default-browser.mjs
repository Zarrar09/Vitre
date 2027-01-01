// Becoming the default browser. A system may leave the last step to the user, in settings of its
// own that open for it, as Windows does. So this asks again and again until it has happened, and
// whoever shows it can say meanwhile what is still to be done.

import { Emitter } from './emitter.mjs';

const EVERY_MS = 1000;
const LOOKS = 300;       // five minutes, then somebody has decided against it

export class DefaultBrowser extends Emitter {
  state = 'no';          // 'no', 'asking' the system, 'waiting' for the user there, or 'yes'
  #startup; #timer; #cancel = null;

  // startup: the host's StartupHost. timer(fn, ms) repeats fn, and returns what stops it.
  constructor({ startup, timer = (fn, ms) => { const id = setInterval(fn, ms); return () => clearInterval(id); } }) {
    super('change');
    this.#startup = startup;
    this.#timer = timer;
  }

  // What the user has to do in the system's settings, in a few words.
  get lastStep() { return this.#startup.lastStep ?? ''; }

  // How it is now: it may have been changed anywhere.
  async refresh() {
    if (this.state === 'asking') return;
    if (await this.#startup.isDefault()) this.#become('yes');
    else if (!this.#cancel) this.#become('no');
  }

  async ask() {
    if (this.state === 'asking') return;
    this.stop();
    this.#become('asking');
    if (await this.#startup.makeDefault()) return void this.#become('yes');
    let left = LOOKS;
    this.#cancel = this.#timer(() => { if (--left <= 0) this.stop(); return this.refresh(); }, EVERY_MS);
    this.#become('waiting');
  }

  // Nobody sees it any more, or it is done.
  stop() {
    this.#cancel?.();
    this.#cancel = null;
  }

  #become(state) {
    if (state === 'yes') this.stop();
    if (this.state === state) return;
    this.state = state;
    this.emit('change', state);
  }
}
