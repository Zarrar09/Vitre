// What the first start sounds like (issue #390): soft bells for what is done, a click for a key and
// a quiet chord under all of it. The notes are in core/tour-tune.mjs and are played here, so no
// sound file is needed. Nothing sounds before start(), which is called at the first press.

import { chordOf, phrase, pitch, RISE, stepUp } from '../../core/tour-tune.mjs';
import { Emitter } from '../../core/emitter.mjs';
import { h } from '../dom.mjs';
import { icon } from '../icon.mjs';

const LOUD = 0.42;                          // all of it, of what there is
const PAD = 0.032, BELL = 0.15, SMALL = 0.055, CLICK = 0.16;
const RING_S = 1.9, SMALL_RING_S = 0.7;
const SMALL_APART_S = 0.045;                // many small things at once are not a noise
const GLIDE_S = 0.9;                        // from chord to chord
const FADE_S = 0.35, ENDS_S = 1.4;

export class TourTones extends Emitter {
  #win;
  #ctx = null;
  #out; #bells; #pad;
  #voices = [];
  #isOn = true;
  #hushed = false;
  #turn = 0;                                // how many things were done
  #small = 0; #smallAt = -1;

  constructor({ win }) {
    super('change');
    this.#win = win;
  }

  get isOn() { return this.#isOn; }
  turn(on) {
    this.#isOn = on;
    this.#fade(this.#out, on ? LOUD : 0);
    this.emit('change', on);
  }

  start() {
    if (this.#ctx || typeof this.#win.AudioContext !== 'function') return;
    const ctx = this.#ctx = new this.#win.AudioContext();
    this.#out = this.#gain(this.#isOn ? LOUD : 0, ctx.destination);
    this.#bells = this.#gain(1, this.#out);
    // An echo, a little duller each time, makes a room of it.
    const echo = ctx.createDelay(1), dull = this.#filter('lowpass', 1600), back = this.#gain(0.36, echo), sends = this.#gain(0.3, echo);
    echo.delayTime.value = 0.29;
    echo.connect(dull);
    dull.connect(back);
    dull.connect(this.#out);
    this.#bells.connect(sends);
    this.#startPad();
  }

  // ---- What there is to hear

  // A thing was done: the next notes of the tune.
  done() { for (const { note, at } of phrase(this.#turn++)) this.#strike(note, at / 1000, BELL, RING_S); }

  // How it opens, and how it ends.
  rise() { for (const { note, at } of RISE) this.#strike(note, at / 1000, BELL * 0.8, RING_S * 1.5); }

  // One of many small things.
  small() {
    const now = this.#ctx?.currentTime ?? 0;
    if (now - this.#smallAt < SMALL_APART_S) return;
    this.#smallAt = now;
    this.#strike(stepUp(this.#small++), 0, SMALL, SMALL_RING_S);
  }

  // A key goes down.
  click() {
    if (!this.#sounds) return;
    const { currentTime: now } = this.#ctx, own = this.#gain(0, this.#bells), tone = this.#ctx.createOscillator();
    tone.frequency.setValueAtTime(260, now);
    tone.frequency.exponentialRampToValueAtTime(120, now + 0.05);
    own.gain.setValueAtTime(CLICK, now);
    own.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    tone.connect(own);
    tone.start(now);
    tone.stop(now + 0.08);
  }

  // The chord under a chapter.
  chapter(name) {
    if (!this.#ctx) return;
    chordOf(name).forEach((note, i) => { for (const voice of this.#voices[i]) voice.frequency.setTargetAtTime(pitch(note), this.#ctx.currentTime, GLIDE_S / 3); });
  }

  // Makes way for something else that is to be heard.
  hush(on) {
    this.#hushed = on;
    this.#fade(this.#pad, on ? 0 : PAD);
  }

  close() {
    const ctx = this.#ctx;
    if (!ctx) return;
    this.#ctx = null;
    this.#out.gain.setTargetAtTime(0, ctx.currentTime, ENDS_S / 4);
    this.#win.setTimeout(() => ctx.close().catch(() => {}), ENDS_S * 1000);
  }

  // ----

  get #sounds() { return !!this.#ctx && this.#isOn && !this.#hushed; }

  // A bell: a tone with two fainter ones above it, that are gone sooner.
  #strike(note, after, loud, ring) {
    if (!this.#sounds) return;
    const from = this.#ctx.currentTime + after, f = pitch(note);
    for (const [times, part, lasts] of [[1, 1, 1], [2, 0.16, 0.6], [3, 0.12, 0.4]]) {
      const tone = this.#ctx.createOscillator(), own = this.#gain(0, this.#bells), end = from + ring * lasts;
      tone.frequency.value = f * times;
      own.gain.setValueAtTime(0, from);
      own.gain.linearRampToValueAtTime(loud * part, from + 0.007);
      own.gain.exponentialRampToValueAtTime(0.0001, end);
      tone.connect(own);
      tone.start(from);
      tone.stop(end);
    }
  }

  // Two voices for each note of the chord, a little apart, behind a filter that breathes.
  #startPad() {
    const ctx = this.#ctx, soft = this.#filter('lowpass', 560), breath = ctx.createOscillator();
    this.#pad = this.#gain(0, this.#out);
    soft.connect(this.#pad);
    breath.frequency.value = 0.08;
    breath.connect(this.#gain(170, soft.frequency));
    breath.start();
    this.#voices = chordOf('start').map(note => [-5, 5].map(detune => {
      const voice = ctx.createOscillator();
      voice.type = 'triangle';
      voice.frequency.value = pitch(note);
      voice.detune.value = detune;
      voice.connect(soft);
      voice.start();
      return voice;
    }));
    this.#pad.gain.setTargetAtTime(PAD, ctx.currentTime, 1.2);
  }

  #gain(value, to) {
    const node = this.#ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  }

  #filter(type, frequency) {
    const node = this.#ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    return node;
  }

  #fade(node, to) { if (this.#ctx) node.gain.setTargetAtTime(to, this.#ctx.currentTime, FADE_S / 3); }
}

// The button that turns them off and on again. words: whether it says so, and not only shows it.
export function soundSwitch(tones, { cls, words = false }) {
  const label = h('span', {}), sign = h('span', { class: 'vt-tour-sound-sign' });
  const el = h('button', { class: cls, type: 'button', onclick: () => tones.turn(!tones.isOn) }, sign, words ? label : null);
  const update = () => {
    const says = tones.isOn ? 'Sound on' : 'Sound off';
    sign.replaceChildren(icon(tones.isOn ? 'speaker' : 'muted'));
    label.textContent = says;
    el.title = tones.isOn ? 'Turn the sound off' : 'Turn the sound on';
    el.setAttribute('aria-label', says);
    el.setAttribute('aria-pressed', String(tones.isOn));
  };
  tones.on('change', update);
  update();
  return el;
}
