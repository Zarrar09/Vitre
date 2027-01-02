// The notch's tools (issue #105): state shared by every window through prefs, what a running
// tool shows on the resting island, and the card each tool opens into.
// Nothing ticks on its own. The island asks next() how long until anything it shows changes
// and redraws then, so an idle notch costs nothing and a running timer a redraw a second, or a few
// for the ring of a short one.

import { h } from './dom.mjs';
import { Emitter } from '../core/emitter.mjs';
import { RADIUS } from './island-parts.mjs';
import { DIAL_RADIUS, timerCard, stopwatchCard, clockCard } from './notch-time.mjs';
import { mediaCard } from './notch-media.mjs';
import { inUseCard } from './notch-in-use.mjs';
import {
  WIDGETS, TIMER_OFF, STOPWATCH_OFF, WIDGET_LABELS, timerView, timerStart, stopwatchView, clockText, clockFace,
  nextTick, quickTimes, ringStep, usedTime,
} from '../core/notch-tools.mjs';

export const TIMER_KEY = 'state.notchTimer';
export const TIMES_KEY = 'state.notchTimes';
export const WATCH_KEY = 'state.notchWatch';
// A finished timer shows this long, then clears itself (issue #130).
const ALARM_SHOWS_MS = 60000;
const HOSTED = ['downloads', 'extensions'];
// The cards about a tab, by the name of what is pressed to open them.
const TAB_CARDS = { media: { label: 'Media', make: mediaCard }, use: { label: 'In use', make: inUseCard } };
export const WIDGET_ICONS = { pins: 'pin', alerts: 'bell', downloads: 'download', extensions: 'extensions', timer: 'hourglass', stopwatch: 'timer', clock: 'clock', note: 'note' };

export class NotchTools {
  #prefs; #settings; #model; #tabs; #now; #notify; #lists;
  #events = new Emitter('change');
  #unsubs = [];
  #alarm = 0;
  #media = null;     // id of the tab that played sound last
  #volumes = new Map();  // tab id -> the volume set from the notch, 0 to 1

  // notify(note): optional, the host's.
  // lists: the widgets that show something of the host's, by name, as functions that make their
  // card (notch-lists.mjs). One the host cannot fill is left out, and so is its widget.
  constructor({ prefs, settings, model, tabs, now = () => Date.now(), notify = null, lists = {} }) {
    this.#lists = lists;
    this.#prefs = prefs;
    this.#settings = settings;
    this.#model = model;
    this.#tabs = tabs;
    this.#now = now;
    this.#notify = notify;
    const changed = () => this.#events.emit('change');
    this.#unsubs.push(prefs.on(TIMER_KEY, () => { this.#armAlarm(); changed(); }));
    this.#unsubs.push(prefs.on(WATCH_KEY, changed));
    for (const w of [...WIDGETS, 'clockFace']) this.#unsubs.push(settings.on(`notch.${w}`, changed));
    this.#unsubs.push(model.on('change', () => this.#trackMedia()));
    this.#trackMedia();
    this.#armAlarm();
  }

  on(fn) { return this.#events.on('change', fn); }
  now() { return this.#now(); }
  get widgets() { return WIDGETS.filter(w => this.#settings.get(`notch.${w}`) && (!HOSTED.includes(w) || this.#lists[w])); }
  setWidget(name, on) { this.#settings.set(`notch.${name}`, on); }
  label(name) { return WIDGET_LABELS[name] ?? TAB_CARDS[name]?.label ?? name; }
  // Whether a card of this name is about a tab, and so needs no widget.
  isTabCard(name) { return name in TAB_CARDS; }
  iconFor(name) { return WIDGET_ICONS[name] ?? 'apps'; }

  // quiet: nothing is posted when it ends.
  get timer() { return { ...TIMER_OFF, ...(this.#prefs.get(TIMER_KEY, null) ?? {}) }; }
  set timer({ end, left, length, quiet }) { this.#prefs.set(TIMER_KEY, end || left ? { end, left, length, ...(quiet ? { quiet } : {}) } : undefined); }
  get watch() { return { ...STOPWATCH_OFF, ...(this.#prefs.get(WATCH_KEY, null) ?? {}) }; }
  set watch(w) { this.#prefs.set(WATCH_KEY, w.start || w.banked ? { start: w.start, banked: w.banked } : undefined); }

  // The time as the notch shows it (clock-face.mjs), or null with the clock off.
  clock(now = this.#now()) { return this.#settings.get('notch.clock') ? this.time(now) : null; }
  time(now = this.#now()) { return { ...clockFace(now), face: this.#settings.get('notch.clockFace') }; }

  // What a running tool shows on the resting island, or null.
  activity(now = this.#now()) {
    const view = timerView(this.timer, now);
    if (view.status === 'done' && now - this.timer.end < ALARM_SHOWS_MS) return { kind: 'alarm', length: view.length };
    if (view.status === 'running') return { kind: 'timer', remaining: view.remaining, length: view.length };
    const w = stopwatchView(this.watch, now);
    if (w.status === 'running') return { kind: 'stopwatch', elapsed: w.elapsed };
    return null;
  }

  // Milliseconds until anything shown for this activity or card changes, or 0 for never.
  next(activity, card, now = this.#now()) {
    const waits = [];
    if (activity?.kind === 'timer') {
      // The island shows m:ss, so it redraws as the second it shows changes, and past an
      // hour, h:mm, as the minute does.
      const r = activity.remaining;
      waits.push(r > 3600000 ? r - Math.floor((r - 1) / 60000) * 60000 : r - (Math.ceil(r / 1000) - 1) * 1000);
      waits.push(ringStep(activity.length, RADIUS));
    }
    if (activity?.kind === 'stopwatch') waits.push(nextTick(activity.elapsed));
    if (activity?.kind === 'alarm') waits.push(Math.max(250, this.timer.end + ALARM_SHOWS_MS - now));
    if (card === 'timer') {
      const view = timerView(this.timer, now);
      // The card shows seconds: until the shown second changes, or the end.
      if (view.status === 'running') waits.push(view.remaining - (Math.ceil(view.remaining / 1000) - 1) * 1000, ringStep(view.length, DIAL_RADIUS));
    }
    if (card === 'stopwatch' && this.watch.start) waits.push(1000 - (stopwatchView(this.watch, now).elapsed % 1000));
    if (card === 'clock' || this.#settings.get('notch.clock')) waits.push(60000 - (now % 60000));
    return waits.length ? Math.max(40, Math.min(...waits)) : 0;
  }

  // Starts a timer of a length the user chose, which is offered again next time. A quiet one is
  // only shown to them, and is not.
  startTimer(ms, { quiet = false } = {}) {
    if (!quiet) this.#prefs.set(TIMES_KEY, usedTime(this.#times, ms));
    this.timer = { ...timerStart(ms, this.#now()), quiet };
  }

  stopQuietTimer() { if (this.timer.quiet) this.timer = TIMER_OFF; }

  get #times() { return this.#prefs.get(TIMES_KEY, null) ?? []; }
  get quickTimes() { return quickTimes(this.#times); }
  get lastTime() { return this.#times[0] ?? 5 * 60000; }

  // One more minute for a timer that is done.
  snooze() { this.timer = timerStart(60000, this.#now()); }

  dismissAlarm() { if (timerView(this.timer, this.#now()).status === 'done') this.timer = TIMER_OFF; }

  // A timer that ends while the browser runs pulses the island and posts one notification,
  // whichever window gets there first.
  #armAlarm() {
    clearTimeout(this.#alarm);
    const timer = this.timer;
    if (!(timer.end > 0)) return;
    const wait = timer.end - this.#now();
    if (wait <= 0) {
      // Finished, now or while the browser was closed: it goes by itself if no one clears it.
      this.#alarm = setTimeout(() => this.dismissAlarm(), Math.max(0, wait + ALARM_SHOWS_MS));
      return;
    }
    this.#alarm = setTimeout(() => {
      this.#events.emit('change');
      const now = this.timer;
      if (now.end !== timer.end || now.notified || now.quiet) return;
      this.#prefs.set(TIMER_KEY, { ...now, notified: true });
      this.#notify?.({ title: 'Timer done', body: `${clockText(timer.length, { ceil: true })} is up.`, inNotch: true });
    }, Math.min(wait + 20, 2 ** 31 - 1));
  }

  #trackMedia() {
    const tabs = this.#model.all();
    const playing = tabs.find(t => t.active && t.audible) ?? tabs.find(t => t.audible);
    const before = this.#media;
    if (playing) this.#media = playing.id;
    else if (this.#media && !tabs.some(t => t.id === this.#media)) this.#media = null;
    if (before !== this.#media) this.#events.emit('change');
  }

  // The volume set from the notch for a tab (1 until it is changed), and setting it
  // (issue #115). Nothing where the host cannot.
  volumeOf(id) { return this.#volumes.get(id) ?? 1; }

  setVolume(id, volume) {
    if (!this.#tabs.canSetVolume) return null;
    const v = Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100;
    if (!this.#tabs.setVolume(id, v)) return null;
    this.#volumes.set(id, v);
    return v;
  }

  mediaTab() { return this.#media ? this.#model.all().find(t => t.id === this.#media) ?? null : null; }

  // The card for a tool: { el, update(now) }. update redraws only what moves.
  // tab: the id of the tab a card is about (issue #115); close(): closes the card; told(action):
  // the tab was made to play, pause or skip.
  card(name, { tab = null, close = () => {}, told = () => {} } = {}) {
    if (TAB_CARDS[name]) return TAB_CARDS[name].make({ tools: this, tabs: this.#tabs, model: this.#model, id: tab ?? this.#media, close, told });
    if (this.#lists[name]) return this.#lists[name]({ close, now: this.#now, changed: () => this.#events.emit('change') });
    switch (name) {
      case 'timer': return timerCard(this);
      case 'stopwatch': return stopwatchCard(this);
      case 'clock': return clockCard(this, () => this.#settings.get('notch.clockZone'));
      default: return { el: h('div'), update() {} };
    }
  }

  dispose() {
    for (const u of this.#unsubs) u();
    clearTimeout(this.#alarm);
  }
}
