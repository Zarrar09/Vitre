// Rebindable shortcuts. Combos are strings such as "Alt+Q" or "Mod+Shift+U".
// Mod means Cmd on macOS and Ctrl elsewhere.

const MODS = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'];
const CODE_KEYS = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Backquote: '`', Equal: '=', Minus: '-',
};

export function parseCombo(str, platform = 'linux') {
  if (!str) return null;
  const parts = str.split('+');
  // A trailing "+" key would be written "Mod++"; not supported, keep combos simple.
  const key = parts.pop();
  if (!key) return null;
  const c = { ctrl: false, alt: false, shift: false, meta: false, key: key.length === 1 ? key.toUpperCase() : key };
  for (const p of parts) {
    if (!MODS.includes(p)) return null;
    if (p === 'Mod') c[platform === 'mac' ? 'meta' : 'ctrl'] = true;
    else c[p.toLowerCase()] = true;
  }
  return c;
}

// What is printed on a key, where a layout may have moved it.
const SIGN = /^[a-z,./;'[\]\\`=-]$/i;

// A letter or sign is the key that has it on it. A layout without it, in another alphabet or with an
// Alt that types something else, has it where a US keyboard does.
export function keyFromEvent(e) {
  if (e.key && SIGN.test(e.key)) return e.key.toUpperCase();
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(e.code)) return e.code;
  if (CODE_KEYS[e.code]) return CODE_KEYS[e.code];
  if (e.key && e.key.length === 1) return e.key.toUpperCase();
  return e.key;
}

export function isModifierKey(e) {
  return ['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph'].includes(e.key);
}

// Canonical string for an event, using Mod for the platform's primary modifier.
export function comboFromEvent(e, platform = 'linux') {
  if (isModifierKey(e)) return null;
  const mods = [];
  const primary = platform === 'mac' ? e.metaKey : e.ctrlKey;
  if (primary) mods.push('Mod');
  if (platform === 'mac' && e.ctrlKey) mods.push('Ctrl');
  if (platform !== 'mac' && e.metaKey) mods.push('Meta');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  return [...mods, keyFromEvent(e)].join('+');
}

export function matches(e, combo) {
  if (!combo) return false;
  return e.ctrlKey === combo.ctrl && e.altKey === combo.alt && e.shiftKey === combo.shift &&
    e.metaKey === combo.meta && keyFromEvent(e) === combo.key;
}

// Normalised form so "Ctrl+Shift+U" and "Shift+Mod+U" compare equal on the same platform. Each is worked
// out once: the settings compare every shortcut with all the others.
const normals = new Map();
export function normalize(str, platform = 'linux') {
  const id = `${platform} ${str}`;
  if (!normals.has(id)) {
    const parts = parseCombo(str, platform);
    normals.set(id, parts ? [parts.ctrl && 'Ctrl', parts.meta && 'Meta', parts.alt && 'Alt', parts.shift && 'Shift', parts.key].filter(Boolean).join('+') : '');
  }
  return normals.get(id);
}

const MAC_SYMBOLS = { Ctrl: '\u2303', Meta: '\u2318', Alt: '\u2325', Shift: '\u21e7', Space: 'Space', Enter: '\u21a9', ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192' };

const capName = (key, platform) => (platform === 'mac' ? MAC_SYMBOLS : { Meta: 'Win' })[key] ?? key.replace('Arrow', '');

// The keys of a shortcut as they are written on the keyboard, one by one.
export function comboKeys(str, platform = 'linux') {
  const normal = normalize(str, platform);
  return normal ? normal.split('+').map(key => capName(key, platform)) : [];
}

// The key of an event, and those held down with it, written the same way.
export const eventKey = (e, platform = 'linux') => (isModifierKey(e) ? null : capName(keyFromEvent(e), platform));
export const heldModifiers = (e, platform = 'linux') => [e.ctrlKey && 'Ctrl', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean).map(key => capName(key, platform));

export const formatCombo = (str, platform = 'linux') => comboKeys(str, platform).join(platform === 'mac' ? '' : '+');

export class Hotkeys {
  #settings; #platform;
  #bindings = new Map();
  #held = null;
  #target = null;
  #suspended = 0;

  constructor({ settings, platform = 'linux' }) {
    this.#settings = settings;
    this.#platform = platform;
  }

  get platform() { return this.#platform; }

  // onDown(event) runs on the combo. onRelease(event) runs when any key of a held combo is released.
  // hold: the combo is held by its modifiers, like Ctrl+Tab. Key repeats and the same combo with
  // Shift added also run onDown, and onRelease waits for Ctrl, Alt or Meta to be released.
  // when(): the binding only applies while it returns true, so the key falls through otherwise.
  // settingKey names the setting that holds the combo. With none, combo is a fixed one, for
  // keys such as Alt+1 to Alt+5 that come as a set rather than one at a time, or a function
  // that returns it when it depends on a setting.
  register(action, settingKey, { onDown, onRelease, hold = false, when = null, combo = '' } = {}) {
    this.#bindings.set(action, { settingKey, combo, onDown, onRelease, hold, when });
  }

  #text(b) { return b.settingKey ? this.#settings.get(b.settingKey) : typeof b.combo === 'function' ? b.combo() : b.combo; }

  comboFor(action) {
    const binding = this.#bindings.get(action);
    return binding ? this.#text(binding) : '';
  }

  // Actions that share a combo. Returns [[combo, [actions...]], ...].
  conflicts() {
    const by = new Map();
    for (const [action, b] of this.#bindings) {
      const normal = normalize(this.#text(b), this.#platform);
      if (!normal) continue;
      by.set(normal, [...(by.get(normal) ?? []), action]);
    }
    return [...by].filter(([, list]) => list.length > 1);
  }

  // Which other action already uses a combo, for warnings while rebinding.
  conflictFor(combo, except) {
    const normal = normalize(combo, this.#platform);
    for (const [action, b] of this.#bindings) {
      if (action !== except && normal && normalize(this.#text(b), this.#platform) === normal) return action;
    }
    return null;
  }

  // While suspended (for example when recording a new shortcut) no action fires.
  suspend() { this.#suspended++; this.#held = null; }
  resume() { this.#suspended = Math.max(0, this.#suspended - 1); }
  get suspended() { return this.#suspended > 0; }

  handleKeyDown(e) {
    if (this.#suspended) return false;
    if (e.repeat && this.#held && !this.#bindings.get(this.#held.action)?.hold) { e.preventDefault(); return true; }
    for (const [action, b] of this.#bindings) {
      if (b.when && !b.when()) continue;
      const combo = parseCombo(this.#text(b), this.#platform);
      const hit = matches(e, combo) || (b.hold && combo && !combo.shift && e.shiftKey && matches(e, { ...combo, shift: true }));
      if (!hit) continue;
      e.preventDefault();
      e.stopPropagation();
      this.#held = b.onRelease ? { action, combo } : null;
      b.onDown?.(e);
      return true;
    }
    return false;
  }

  handleKeyUp(e) {
    if (!this.#held) return false;
    const { action, combo } = this.#held;
    const key = keyFromEvent(e);
    const holdKeys = this.#bindings.get(action)?.hold
      ? [combo.ctrl && 'Control', combo.alt && 'Alt', combo.meta && 'Meta'].filter(Boolean) : [];
    const released = holdKeys.length ? holdKeys.includes(e.key) : key === combo.key ||
      (combo.alt && e.key === 'Alt') || (combo.ctrl && e.key === 'Control') ||
      (combo.meta && e.key === 'Meta') || (combo.shift && e.key === 'Shift');
    if (!released) return false;
    this.#held = null;
    this.#bindings.get(action)?.onRelease?.(e);
    return true;
  }

  // Cancels a pending hold, for example when the launcher closes another way.
  release() { this.#held = null; }

  attach(target) {
    this.detach();
    this.#target = target;
    this.onKeyDown = e => this.handleKeyDown(e);
    this.onKeyUp = e => this.handleKeyUp(e);
    this.onBlur = () => this.release();
    target.addEventListener('keydown', this.onKeyDown, true);
    target.addEventListener('keyup', this.onKeyUp, true);
    target.addEventListener('blur', this.onBlur);
  }

  detach() {
    if (!this.#target) return;
    this.#target.removeEventListener('keydown', this.onKeyDown, true);
    this.#target.removeEventListener('keyup', this.onKeyUp, true);
    this.#target.removeEventListener('blur', this.onBlur);
    this.#target = null;
  }
}
