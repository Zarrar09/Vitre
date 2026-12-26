// The host's downloads with one more among them that is made up, for the tour to show what becomes of
// a file (issue #361). Nothing is fetched or written for it, and nobody else hears of it: the notch
// and its list look here, everything else at the host's own. It passes all the rest on as it is.

import { Emitter } from './emitter.mjs';

const ID = 'staged';

export class StagedDownloads {
  #host; #now;
  #events = new Emitter('change', 'list');
  #file = null;
  #percent = null;

  // host: a DownloadHost (host.mjs).
  constructor(host, { now = () => Date.now() } = {}) {
    this.#host = host;
    this.#now = now;
  }

  on(type, fn) {
    const offs = [this.#host.on(type, fn), ...(type === 'change' || type === 'list' ? [this.#events.on(type, fn)] : [])];
    return () => { for (const off of offs) off(); };
  }

  // file: { name, total, loaded } as far as it has come, all of it when they are the same; null takes
  // it away again.
  stage(file) {
    const percent = file && Math.floor(file.loaded / file.total * 100), was = this.#percent;
    this.#file = file;
    if (percent === was) return;
    this.#percent = percent;
    const active = !!file && percent < 100, done = percent === 100;
    this.#events.emit('change', { active, progress: active ? percent / 100 : null, done });
    if (was === null || !active) this.#events.emit('list');
  }

  async recent(limit, options) {
    const files = await this.#host.recent(limit, options);
    if (!this.#file) return files;
    const { name, total, loaded } = this.#file, over = loaded >= total;
    return [{ id: ID, name, url: '', state: over ? 'done' : 'running', total, loaded, size: total, time: this.#now() }, ...files].slice(0, limit);
  }

  open(id) { if (id !== ID) this.#host.open(id); }
  show(id) { if (id !== ID) this.#host.show(id); }
  cancel(id) { if (id !== ID) this.#host.cancel(id); }
  retry(id) { if (id !== ID) this.#host.retry(id); }
}
