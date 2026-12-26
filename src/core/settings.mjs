// Typed settings on top of a PrefStore. Every value is validated against the schema,
// so the UI never sees a bad value even if prefs were edited by hand.

import { Emitter } from './emitter.mjs';

const HEX = /^#[0-9a-f]{6}$/i;
const HOTKEY = /^((Mod|Ctrl|Alt|Shift|Meta)\+)*([A-Za-z0-9]|F[1-9]|F1[0-2]|Space|Enter|Escape|Tab|Backspace|Delete|Arrow(Up|Down|Left|Right)|[,./;'\[\]\\`=-])$/;

export function validate(def, value) {
  switch (def.type) {
    case 'boolean':
      if (typeof value === 'boolean') return { ok: true, value };
      if (value === 'true' || value === 'false') return { ok: true, value: value === 'true' };
      return { ok: false };
    case 'number': {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isFinite(n)) return { ok: false };
      const lo = def.min ?? -Infinity, hi = def.max ?? Infinity;
      let v = Math.min(hi, Math.max(lo, n));
      // Snap to the step grid that starts at min, then clamp again in case max is off grid.
      if (def.step) {
        const base = Number.isFinite(lo) ? lo : 0;
        v = Math.min(hi, Math.max(lo, base + Math.round((v - base) / def.step) * def.step));
      }
      return { ok: true, value: +v.toFixed(6) };
    }
    case 'enum':
      return def.values.includes(value) ? { ok: true, value } : { ok: false };
    case 'color':
      // An empty colour means none: the surface uses greys, white and black (def.none).
      if (value === '' && def.none) return { ok: true, value };
      return typeof value === 'string' && HEX.test(value) ? { ok: true, value: value.toLowerCase() } : { ok: false };
    case 'hotkey':
      return typeof value === 'string' && (value === '' || HOTKEY.test(value)) ? { ok: true, value } : { ok: false };
    case 'string': {
      if (typeof value !== 'string') return { ok: false };
      const v = value.slice(0, def.maxLength ?? 500);
      // A pattern limits what the string may be; empty always means none.
      return !def.pattern || v === '' || def.pattern.test(v) ? { ok: true, value: v } : { ok: false };
    }
    default:
      return { ok: false };
  }
}

// A schema entry has a default, and may override it per platform with
// defaults: { mac, win, linux }, for example where a shortcut is taken by the OS.
export class Settings {
  #prefs;
  #schema;
  #platform;
  #events = new Emitter();
  #unsubs = [];
  #tried = new Map();      // what is only tried on (tryOn)

  constructor(prefs, schema, { version = 1, migrations = [], platform = 'linux' } = {}) {
    this.#prefs = prefs;
    this.#schema = schema;
    this.#platform = platform;
    this.version = version;
    this.#migrate(migrations);
    for (const key of Object.keys(schema)) {
      this.#unsubs.push(prefs.on(key, () => this.#tell(key)));
    }
  }

  #tell(key) {
    const value = this.get(key);
    this.#events.emit(key, value);
    this.#events.emit('*', { key, value });
  }

  #migrate(migrations) {
    const from = this.#prefs.get('schemaVersion', this.version);
    if (from >= this.version) {
      this.#prefs.set('schemaVersion', this.version);
      return;
    }
    const api = { get: k => this.#prefs.get(k), set: (k, v) => this.#prefs.set(k, v), remove: k => this.#prefs.set(k, undefined) };
    for (const m of migrations.filter(m => m.version > from && m.version <= this.version).sort((a, b) => a.version - b.version)) {
      m.migrate(api);
    }
    this.#prefs.set('schemaVersion', this.version);
  }

  get schema() { return this.#schema; }

  def(key) {
    const def = this.#schema[key];
    if (!def) throw new Error(`Unknown setting: ${key}`);
    return def;
  }

  // The default on this platform.
  defaultOf(key) {
    const def = this.def(key);
    return def.defaults?.[this.#platform] ?? def.default;
  }

  get(key) { return this.#tried.has(key) ? this.#tried.get(key) : this.#stored(key); }

  #stored(key) {
    const def = this.def(key), raw = this.#prefs.get(key);
    if (raw === undefined) return this.defaultOf(key);
    const result = validate(def, raw);
    return result.ok ? result.value : this.defaultOf(key);
  }

  // Returns the stored value, or throws if the value cannot be coerced.
  // Setting the default clears the pref, so a later change of default reaches the user.
  set(key, value) {
    const checked = this.#check(key, value), stored = this.#stored(key), wasTried = this.#tried.delete(key);
    this.#prefs.set(key, Object.is(checked, this.defaultOf(key)) ? undefined : checked);
    if (wasTried && Object.is(checked, stored)) this.#tell(key);     // the prefs tell only of a change
    return checked;
  }

  // Shows these values without keeping them: all of this window goes by them, and nothing is stored,
  // so a window that is closed meanwhile leaves no trace of it. They take the place of what was
  // tried on before; with none it is as it is set again.
  tryOn(values = {}) {
    const before = new Map([...this.#tried.keys(), ...Object.keys(values)].map(key => [key, this.get(key)]));
    this.#tried = new Map(Object.entries(values).map(([key, value]) => [key, this.#check(key, value)]));
    for (const [key, value] of before) if (!Object.is(this.get(key), value)) this.#tell(key);
  }

  #check(key, value) {
    const result = validate(this.def(key), value);
    if (!result.ok) throw new TypeError(`Invalid value for ${key}: ${JSON.stringify(value)}`);
    return result.value;
  }

  reset(key) { this.set(key, this.defaultOf(key)); }

  resetAll() { for (const k of Object.keys(this.#schema)) this.reset(k); }

  isDefault(key) { return Object.is(this.get(key), this.defaultOf(key)); }

  all() { return Object.fromEntries(Object.keys(this.#schema).map(k => [k, this.get(k)])); }

  // Only values that differ from the defaults, so exports stay short and survive default changes.
  export() {
    const values = {};
    for (const k of Object.keys(this.#schema)) { const value = this.#stored(k); if (!Object.is(value, this.defaultOf(k))) values[k] = value; }
    return { vitre: 'settings', version: this.version, values };
  }

  import(data) {
    const values = data?.values ?? data;
    const applied = [], rejected = [];
    if (!values || typeof values !== 'object') return { applied, rejected: ['<root>'] };
    for (const [k, v] of Object.entries(values)) {
      if (!this.#schema[k]) { rejected.push(k); continue; }
      try { this.set(k, v); applied.push(k); } catch { rejected.push(k); }
    }
    return { applied, rejected };
  }

  // fn(value) for one key, or fn({ key, value }) for '*'.
  on(key, fn) {
    if (key !== '*') this.def(key);
    return this.#events.on(key, fn);
  }

  dispose() { for (const u of this.#unsubs) u(); }
}
