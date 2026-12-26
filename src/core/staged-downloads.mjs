// The host's downloads with one more among them that is made up, for the tour to show what becomes of
// a file (issue #361). Nothing is fetched or written for it, and nobody else hears of it: the notch
// and its list look here, everything else at the host's own. It passes all the rest on as it is.

import { Emitter } from './emitter.mjs';
import { SpeedTrail } from './speed-trail.mjs';

const ID = 'staged';

export class StagedDownloads {
  #host; #now;
  #events = new Emitter('change', 'list', 'move');
  #file = null;
  #at = 0;                 // when it was as far as it is
  #speed = 0;
  #trail = new SpeedTrail();
  #percent = null;

  // host: a DownloadHost (host.mjs).
  constructor(host, { now = () => Date.now() } = {}) {
    this.#host = host;
    this.#now = now;
  }

  on(type, fn) {
    const offs = [this.#host.on(type, fn), ...(type === 'start' ? [] : [this.#events.on(type, fn)])];
    return () => { for (const off of offs) off(); };
  }

  // file: { name, total, loaded } as far as it has come, all of it when they are the same; null takes
  // it away again.
  stage(file) {
    const percent = file && Math.floor(file.loaded / file.total * 100), was = this.#percent, now = this.#now();
    if (was === null) this.#trail = new SpeedTrail();
    if (file && this.#file && now > this.#at) this.#trail.add(file.loaded / file.total, this.#speed = (file.loaded - this.#file.loaded) / (now - this.#at) * 1000);
    this.#file = file;
    this.#at = now;
    if (percent === was) return;
    this.#percent = percent;
    const active = !!file && percent < 100, done = percent === 100;
    this.#events.emit('change', { active, progress: active ? percent / 100 : null, done });
    this.#events.emit(was === null || !active ? 'list' : 'move');
  }

  // The made-up file as a DownloadInfo.
  #info() {
    const { name, total, loaded } = this.#file;
    return { id: ID, name, url: '', page: '', state: loaded >= total ? 'done' : 'running', total, loaded, size: total, time: this.#now(), speed: this.#speed, movedAt: this.#at, trail: this.#trail };
  }

  underWay() { return [...(this.#file && this.#file.loaded < this.#file.total ? [this.#info()] : []), ...this.#host.underWay()]; }

  async recent(limit, options) {
    const files = await this.#host.recent(limit, options);
    return this.#file ? [this.#info(), ...files].slice(0, limit) : files;
  }

  hasPicture(name) { return this.#host.hasPicture(name); }
  async picture(id) { return id === ID ? null : this.#host.picture(id); }
  drag(id, dataTransfer) { return id !== ID && this.#host.drag(id, dataTransfer); }

  // What is done to a file is done to the host's own, and nothing to the made-up one.
  #pass(act, id, ...rest) { return id === ID ? undefined : this.#host[act](id, ...rest); }
  open(id) { return this.#pass('open', id); }
  show(id) { return this.#pass('show', id); }
  pause(id) { return this.#pass('pause', id); }
  retry(id) { return this.#pass('retry', id); }
  cancel(id) { return this.#pass('cancel', id); }
  openWhenDone(id, on) { return this.#pass('openWhenDone', id, on); }
  keepAfterAll(id) { return this.#pass('keepAfterAll', id); }
  remove(id) { return this.#pass('remove', id); }
  deleteFile(id) { return this.#pass('deleteFile', id); }
}
