// The keys of a shortcut, drawn as they are on a keyboard (issue #354). They press themselves, over
// and over, to show how it goes. They also go down with the real ones, and leave it to them then.

import { h } from '../dom.mjs';
import { eventKey, heldModifiers } from '../../core/hotkeys.mjs';

const SIGNS = { Left: '\u2190', Right: '\u2192', Up: '\u2191', Down: '\u2193', Enter: 'Enter \u21b5' };
const FIRST_MS = 1100;     // before the first round
const STEP_MS = 330;       // from one key to the next
const HOLD_MS = 700;       // all of them down
const REST_MS = 1500;
const LEFT_MS = 2600;      // after a real key, until they show it again

export class KeyCaps {
  #win; #platform; #motion; #caps; #rounds;
  #timer = 0;
  #showing = null;
  #act = null;             // what they do for someone, once all of them are down
  #typed = new Set();      // the real keys that are down, but for those held with them

  // keys: as comboKeys gives them. rounds: which of them are pressed together, one after the other,
  // where that is not simply all.
  constructor({ keys, rounds = [keys], win, platform, motion }) {
    this.#win = win;
    this.#platform = platform;
    this.#motion = motion;
    this.#rounds = rounds;
    this.#caps = new Map(keys.map(key => [key, h('kbd', { class: 'vt-cap' }, h('span', { text: SIGNS[key] ?? key }))]));
    this.el = h('div', { class: 'vt-caps', role: 'img', 'aria-label': rounds.map(round => round.join(' + ')).join(', ') }, ...this.#caps.values());
  }

  start() {
    this.#win.addEventListener('keydown', this.#onKey, true);
    this.#win.addEventListener('keyup', this.#onKey, true);
    this.#win.addEventListener('blur', this.#onBlur);
    this.#show(FIRST_MS);
  }

  stop() {
    this.#win.removeEventListener('keydown', this.#onKey, true);
    this.#win.removeEventListener('keyup', this.#onKey, true);
    this.#win.removeEventListener('blur', this.#onBlur);
    this.#rest();
  }

  // Presses them once more, and has act() happen as they are down.
  once(act) {
    if (this.#motion.effective === 'off') { act(); return; }
    this.#act = act;
    this.#show(0);
  }

  // They were pressed: all of them light up, whatever became of the events.
  light() {
    this.#rest();
    this.#press([...this.#caps.keys()], 'data-held');
  }

  // ---- Showing it

  #show(after) {
    this.#rest();
    if (this.#motion.effective === 'off') return;
    this.#showing = this.#presses();
    this.#timer = this.#win.setTimeout(() => this.#next(), after);
  }

  *#presses() {
    while (true) for (const round of this.#rounds) {
      for (let n = 1; n <= round.length; n++) yield { down: round.slice(0, n), ms: n < round.length ? STEP_MS : HOLD_MS, all: n === round.length };
      yield { down: [], ms: REST_MS };
    }
  }

  #next() {
    const { down, ms, all } = this.#showing.next().value, act = all ? this.#act : null;
    this.#press(down, 'data-down');
    this.#timer = this.#win.setTimeout(() => this.#next(), ms);
    if (!act) return;
    this.#act = null;
    act();
  }

  #rest() {
    this.#win.clearTimeout(this.#timer);
    this.#press([], 'data-down');
  }

  #press(keys, mark) { for (const [key, cap] of this.#caps) cap.toggleAttribute(mark, keys.includes(key)); }

  // ---- The real ones

  #onKey = e => {
    const key = eventKey(e, this.#platform);
    if (key) if (e.type === 'keydown') this.#typed.add(key); else this.#typed.delete(key);
    const held = [...heldModifiers(e, this.#platform), ...this.#typed];
    this.#press(held, 'data-held');
    this.#show(held.length ? 2 ** 30 : LEFT_MS);
  };

  #onBlur = () => {
    this.#typed.clear();
    this.#press([], 'data-held');
    this.#show(REST_MS);
  };
}
