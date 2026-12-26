// What sites have to say, for one window (AlertsService.sys.mjs): the contract's AlertHost. A
// message is in one window at a time, so the list of all others is empty.

import { Emitter } from '../../core/emitter.mjs';

export class FirefoxAlerts {
  #shared; #detach;
  #events = new Emitter('change');
  list = [];

  // isCorner: the small window they are in while another app is in front.
  constructor(win, { isCorner = false } = {}) {
    this.#shared = win.ChromeUtils.importESModule(new URL('./AlertsService.sys.mjs', import.meta.url).href).AlertsService;
    const show = list => { this.list = list; this.#events.emit('change'); };
    this.attach = () => { this.#detach = isCorner ? this.#shared.attachCorner(win, show) : this.#shared.attach(win, show); };
    if (!isCorner) this.attach();
  }

  on(type, fn) { return this.#events.on(type, fn); }

  hold(on) { this.#shared.hold(on); }
  open(id, action) { this.#shared.open(id, action); }
  close(id) { this.#shared.close(id); }
  settings(id) { this.#shared.settings(id); }
  block(id) { this.#shared.block(id); }
  get quietUntil() { return this.#shared.quietUntil; }
  quiet(ms) { this.#shared.quiet(ms); }

  ringInNotch() { return this.#shared.ringInNotch(); }

  dispose() { this.#detach?.(); }
}
