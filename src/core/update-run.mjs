// From "there is a new Vitre" to the moment it takes over (issue #381). It says where that stands, and
// the notice (update-notice.mjs) and the settings (update-row.mjs) show it and press its buttons.
//
// The host does the work, as release.update: { get(installer, { onPart, signal }), run(file, installer) }.
// get() resolves to the file once it is all there and is what the release says it is. run() closes the
// browser and hands over to the installer; it resolves to false when the user would rather stay. Both
// reject with a reason to show. tidy() takes away what earlier updates left. Without release.update there is only the page of the release.

import { Emitter } from './emitter.mjs';

const NOTHING = { stage: 'none', version: null, url: null, part: 0, reason: '' };
const reasonOf = (e, otherwise) => e?.reason ?? otherwise;

export class UpdateRun {
  #host; #events = new Emitter();
  #state = NOTHING; #installer = null; #file = null; #abort = null;

  constructor({ update = null } = {}) { this.#host = update; }

  // { stage, version, url, part, reason }. stage: none, offer, getting (part of it is there, 0 to 1),
  // ready, closing, or failed for a reason.
  get state() { return this.#state; }

  // Whether Vitre can do it by itself, or only show the page.
  get byItself() { return !!(this.#host && this.#installer); }

  on(fn) { return this.#events.on('change', fn); }

  #set(change) {
    this.#state = { ...this.#state, ...change };
    this.#events.emit('change', this.#state);
  }

  // A newer release was found. The same one again changes nothing about what is already going on.
  offer({ version, url, installer = null }) {
    if (version === this.#state.version && !['none', 'failed'].includes(this.#state.stage)) return;
    this.#abort?.abort();
    this.#installer = installer;
    this.#file = null;
    this.#set({ ...NOTHING, stage: 'offer', version, url });
  }

  // Nobody wants to hear of it any more.
  clear() {
    if (['offer', 'failed'].includes(this.#state.stage)) this.#set(NOTHING);
  }

  async get() {
    if (!this.byItself || !['offer', 'failed'].includes(this.#state.stage)) return;
    const abort = this.#abort = new AbortController();
    this.#set({ stage: 'getting', part: 0, reason: '' });
    let shown = 0;
    // A step for each percent, as it comes in many small pieces.
    const onPart = part => {
      if (abort.signal.aborted || Math.floor(part * 100) === shown) return;
      shown = Math.floor(part * 100);
      this.#set({ part });
    };
    try {
      const file = await this.#host.get(this.#installer, { onPart, signal: abort.signal });
      if (abort.signal.aborted) return;
      this.#file = file;
      this.#set({ stage: 'ready', part: 1 });
    } catch (e) {
      if (!abort.signal.aborted) this.#set({ stage: 'failed', reason: reasonOf(e, 'The new Vitre could not be downloaded') });
    }
  }

  stop() {
    if (this.#state.stage !== 'getting') return;
    this.#abort.abort();
    this.#set({ stage: 'offer', part: 0 });
  }

  // Closes the browser. The new one opens with the same tabs.
  async restart() {
    if (this.#state.stage !== 'ready') return;
    this.#set({ stage: 'closing', reason: '' });
    try {
      if (!await this.#host.run(this.#file, this.#installer)) this.#set({ stage: 'ready' });
    } catch (e) {
      // What can be put right, such as another window to close, is said and it can be tried again.
      this.#set({ stage: 'ready', reason: reasonOf(e, 'The new Vitre could not be started') });
    }
  }

  tidy() { return this.#host?.tidy(); }

  dispose() { this.#abort?.abort(); }
}
