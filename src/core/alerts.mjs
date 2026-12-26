// What sites have to say, the newest first (issue #332). Each goes again by itself after a while,
// but none while somebody points at them. When there are too many the oldest makes way.

import { Emitter } from './emitter.mjs';

export const STAYS_MS = 6000;
export const AGAIN_MS = 3000;      // what each is still there for once the pointer has left
export const MOST = 3;

export class AlertStack {
  #after;
  #alerts = [];
  #timers = new Map();             // id -> cancel
  #held = false;
  #events = new Emitter('change', 'gone');

  // after(ms, fn): calls fn once, and gives a function that calls it off.
  constructor({ after }) { this.#after = after; }

  // 'change'; 'gone': one that is over, for whatever reason.
  on(type, fn) { return this.#events.on(type, fn); }

  get list() { return [...this.#alerts]; }
  get(id) { return this.#alerts.find(alert => alert.id === id) ?? null; }

  // alert: { id, name, stays }. One with the same name takes the place of the one before. stays: it
  // waits for an answer.
  add(alert) {
    const at = alert.name ? this.#alerts.findIndex(a => a.name === alert.name) : -1;
    const over = at < 0 ? [] : this.#alerts.splice(at, 1, alert);
    if (at < 0) this.#alerts.unshift(alert);
    if (this.#alerts.length > MOST) {
      const rest = this.#alerts.slice(MOST - 1), oldest = rest.findLast(a => !a.stays) ?? rest.at(-1);
      over.push(...this.#alerts.splice(this.#alerts.indexOf(oldest), 1));
    }
    if (!this.#held) this.#start(alert, STAYS_MS);
    this.#done(over);
  }

  remove(id) { this.clear(alert => alert.id === id); }

  // Those for which it holds.
  clear(test = () => true) {
    const over = this.#alerts.filter(test);
    if (!over.length) return;
    this.#alerts = this.#alerts.filter(alert => !over.includes(alert));
    if (!this.#alerts.length) this.#held = false;
    this.#done(over);
  }

  // on: somebody points at them.
  hold(on) {
    if (on === this.#held) return;
    this.#held = on;
    for (const alert of this.list.reverse()) if (on) this.#stop(alert.id); else this.#start(alert, AGAIN_MS);
  }

  #start(alert, ms) {
    this.#stop(alert.id);
    if (!alert.stays) this.#timers.set(alert.id, this.#after(ms, () => this.remove(alert.id)));
  }

  #stop(id) {
    this.#timers.get(id)?.();
    this.#timers.delete(id);
  }

  #done(over) {
    for (const { id } of over) this.#stop(id);
    this.#events.emit('change');
    for (const alert of over) this.#events.emit('gone', alert);
  }
}
