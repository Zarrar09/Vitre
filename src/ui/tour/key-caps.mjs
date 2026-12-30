// The keys of a shortcut, drawn as they are on a keyboard (issue #354). They press themselves, over
// and over, to show how it goes. They go down with the real ones, and leave it to them then. And they
// can be pressed right here, one after the other, by whoever does not find them (issue #390).

import { h } from '../dom.mjs';
import { eventKey, heldModifiers } from '../../core/hotkeys.mjs';
import { KeyTries } from '../../core/key-tries.mjs';

const SIGNS = { Left: '\u2190', Right: '\u2192', Up: '\u2191', Down: '\u2193', Enter: 'Enter \u21b5' };
const FIRST_MS = 1100;     // before the first round
const STEP_MS = 330;       // from one key to the next
const HOLD_MS = 700;       // all of them down
const REST_MS = 1500;
const LEFT_MS = 2600;      // after a real key, until they show it again
const TAPPED_MS = 6000;    // one pressed here stays down for the others
const NEVER_MS = 2 ** 30;

export class KeyCaps {
  #win; #platform; #motion; #caps; #rounds; #tries; #onKeys; #onTap;
  #timer = 0;
  #showing = null;
  #act = null;             // what they do for someone, once all of them are down
  #typed = new Set();      // the real keys that are down, but for those held with them
  #isOver = false;         // they were pressed

  // keys: as comboKeys gives them. rounds: which of them are pressed together, one after the other,
  // where that is not simply all. onKeys(): they were all pressed, in whichever way. onTap(): one was.
  constructor({ keys, rounds = [keys], win, platform, motion, onKeys = () => {}, onTap = () => {} }) {
    this.#win = win;
    this.#platform = platform;
    this.#motion = motion;
    this.#rounds = rounds;
    this.#tries = new KeyTries(rounds);
    this.#onKeys = onKeys;
    this.#onTap = onTap;
    // The keyboard has the real ones, and Show me does it for whoever uses neither.
    this.#caps = new Map(keys.map(key => [key, h('button', { class: 'vt-cap', type: 'button', tabindex: '-1', 'aria-hidden': 'true', onclick: () => this.#tap(key) }, h('span', { text: SIGNS[key] ?? key }))]));
    this.el = h('div', { class: 'vt-caps', role: 'group', 'aria-label': rounds.map(round => round.join(' + ')).join(', ') }, ...this.#caps.values());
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

  // They were pressed: all of them light up and stay so, whatever became of the events.
  light() {
    this.#rest();
    this.#isOver = true;
    this.#mark([...this.#caps.keys()], 'data-held');
    this.#mark([], 'data-wanted');
  }

  // ---- Showing it

  #show(after) {
    this.#rest();
    if (this.#isOver || this.#motion.effective === 'off') return;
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
    this.#mark(down, 'data-down');
    this.#timer = this.#win.setTimeout(() => this.#next(), ms);
    if (!act) return;
    this.#act = null;
    act();
  }

  #rest() {
    this.#win.clearTimeout(this.#timer);
    this.#mark([], 'data-down');
  }

  #mark(keys, mark) { for (const [key, cap] of this.#caps) cap.toggleAttribute(mark, keys.includes(key)); }

  // ---- The real ones

  #onKey = e => {
    if (this.#isOver || e.repeat) return;
    const key = eventKey(e, this.#platform), isDown = e.type === 'keydown';
    if (key) if (isDown) this.#typed.add(key); else this.#typed.delete(key);
    // The Alt on the right types signs on many keyboards, and is an Alt to whoever presses it.
    const held = [...heldModifiers(e, this.#platform), ...(e.getModifierState('AltGraph') ? ['Alt'] : []), ...this.#typed];
    this.#mark(held, 'data-held');
    this.#show(held.length ? NEVER_MS : LEFT_MS);
    // A button that has the focus is pressed by such a key itself.
    if (!isDown || (key === 'Enter' && e.target.closest?.('button'))) return;
    this.#press(held);
  };

  #onBlur = () => {
    this.#typed.clear();
    this.#mark([], 'data-held');
    this.#show(REST_MS);
  };

  // One of these, with the pointer.
  #tap(key) {
    if (this.#isOver) return;
    this.#rest();
    this.#caps.get(key).setAttribute('data-held', '');
    this.#press([key], TAPPED_MS);
    this.#timer = this.#win.setTimeout(() => { this.#mark([], 'data-held'); this.#show(0); }, TAPPED_MS);
  }

  #press(keys, keptMs) {
    if (keys.some(key => this.#caps.has(key))) this.#onTap();
    const now = this.#win.performance.now(), whole = this.#tries.press(keys, now, keptMs);
    this.#mark(whole ? [] : this.#tries.missing(now), 'data-wanted');
    if (whole) this.#onKeys();
  }
}
