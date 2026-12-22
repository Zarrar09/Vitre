// Vitre's own settings, kept in Firefox's: the contract's PrefsHost.

import { Emitter } from '../../core/emitter.mjs';

// Values are stored as JSON strings under vitre.* so any type round trips.
export class FirefoxPrefs {
  #prefs; #prefix; #events = new Emitter(); #observer;

  constructor(Services, prefix = 'vitre.') {
    this.#prefs = Services.prefs;
    this.#prefix = prefix;
    this.#observer = { observe: (_s, _t, name) => {
      const key = name.slice(prefix.length);
      this.#events.emit(key, this.get(key));
    } };
    this.#prefs.addObserver(prefix, this.#observer);
  }

  get(key, fallback) {
    const name = this.#prefix + key;
    if (this.#prefs.getPrefType(name) !== this.#prefs.PREF_STRING) return fallback;
    try { return JSON.parse(this.#prefs.getStringPref(name)); } catch { return fallback; }
  }

  set(key, value) {
    const name = this.#prefix + key;
    if (value === undefined) this.#prefs.clearUserPref(name);
    else this.#prefs.setStringPref(name, JSON.stringify(value));
  }

  on(key, fn) { return this.#events.on(key, fn); }

  dispose() { this.#prefs.removeObserver(this.#prefix, this.#observer); }
}
