// The notch's tools (issue #105): state shared by every window through prefs, what a running
// tool shows on the resting island, and the card each tool opens into.
// Nothing ticks on its own. The island asks next() how long until anything it shows changes
// and redraws then, so an idle notch costs nothing and a running timer one redraw a second.

import { h, icon, letterIcon } from './dom.mjs';
import { iconTile } from './site-icon.mjs';
import { Emitter } from '../core/emitter.mjs';
import { siteOf } from '../core/address.mjs';
import { timerCard, stopwatchCard, clockCard } from './notch-time.mjs';
import {
  WIDGETS, TIMER_OFF, STOPWATCH_OFF, WIDGET_LABELS, timerView, timerStart, stopwatchView, clockText, clockFace,
  nextTick, quickTimes, usedTime,
} from '../core/notch-tools.mjs';

export const TIMER_KEY = 'state.notchTimer';
export const TIMES_KEY = 'state.notchTimes';
export const WATCH_KEY = 'state.notchWatch';
export const NOTE_KEY = 'state.notchNote';
// A finished timer shows this long, then clears itself (issue #130).
const ALARM_SHOWS_MS = 60000;
const NOTE_MAX = 2000;
const HOSTED = ['downloads', 'extensions'];
export const WIDGET_ICONS = { downloads: 'download', extensions: 'extensions', timer: 'hourglass', stopwatch: 'timer', clock: 'clock', note: 'note' };

export class NotchTools {
  #prefs; #settings; #model; #tabs; #now; #notify; #lists;
  #events = new Emitter();
  #unsubs = [];
  #alarm = 0;
  #media = null;     // id of the tab that played sound last
  #volumes = new Map();  // tab id -> the volume set from the notch, 0 to 1
  #noteTimer = 0;

  // notify({ title, body }): optional, a system notification.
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
    for (const w of WIDGETS) this.#unsubs.push(settings.on(`notch.${w}`, changed));
    this.#unsubs.push(model.on('change', () => this.#trackMedia()));
    this.#trackMedia();
    this.#armAlarm();
  }

  on(fn) { return this.#events.on('change', fn); }
  now() { return this.#now(); }
  get widgets() { return WIDGETS.filter(w => this.#settings.get(`notch.${w}`) && (!HOSTED.includes(w) || this.#lists[w])); }
  setWidget(name, on) { this.#settings.set(`notch.${name}`, on); }
  label(name) { return WIDGET_LABELS[name] ?? (name === 'media' ? 'Media' : name); }
  iconFor(name) { return WIDGET_ICONS[name] ?? 'apps'; }

  get timer() { return { ...TIMER_OFF, ...(this.#prefs.get(TIMER_KEY, null) ?? {}) }; }
  set timer(t) { this.#prefs.set(TIMER_KEY, t.end || t.left ? { end: t.end, left: t.left, length: t.length } : undefined); }
  get watch() { return { ...STOPWATCH_OFF, ...(this.#prefs.get(WATCH_KEY, null) ?? {}) }; }
  set watch(w) { this.#prefs.set(WATCH_KEY, w.start || w.banked ? { start: w.start, banked: w.banked } : undefined); }

  // The time as the notch writes it, or null with the clock off.
  clock(now = this.#now()) { return this.#settings.get('notch.clock') ? clockFace(now) : null; }

  // What a running tool shows on the resting island, or null.
  activity(now = this.#now()) {
    const t = timerView(this.timer, now);
    if (t.status === 'done' && now - this.timer.end < ALARM_SHOWS_MS) return { kind: 'alarm', length: t.length };
    if (t.status === 'running') return { kind: 'timer', remaining: t.remaining, length: t.length };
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
    }
    if (activity?.kind === 'stopwatch') waits.push(nextTick(activity.elapsed));
    if (activity?.kind === 'alarm') waits.push(Math.max(250, this.timer.end + ALARM_SHOWS_MS - now));
    if (card === 'timer') {
      const v = timerView(this.timer, now);
      // The card shows seconds: until the shown second changes, or the end.
      if (v.status === 'running') waits.push(v.remaining - (Math.ceil(v.remaining / 1000) - 1) * 1000);
    }
    if (card === 'stopwatch' && this.watch.start) waits.push(1000 - (stopwatchView(this.watch, now).elapsed % 1000));
    if (card === 'clock' || this.#settings.get('notch.clock')) waits.push(60000 - (now % 60000));
    return waits.length ? Math.max(40, Math.min(...waits)) : 0;
  }

  // Starts a timer of a length the user chose, which is offered again next time.
  startTimer(ms) {
    this.#prefs.set(TIMES_KEY, usedTime(this.#times, ms));
    this.timer = timerStart(ms, this.#now());
  }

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
    const t = this.timer;
    if (!(t.end > 0)) return;
    const wait = t.end - this.#now();
    if (wait <= 0) {
      // Finished, now or while the browser was closed: it goes by itself if no one clears it.
      this.#alarm = setTimeout(() => this.dismissAlarm(), Math.max(0, wait + ALARM_SHOWS_MS));
      return;
    }
    this.#alarm = setTimeout(() => {
      this.#events.emit('change');
      const now = this.timer;
      if (now.end !== t.end || now.notified) return;
      this.#prefs.set(TIMER_KEY, { ...now, notified: true });
      this.#notify?.({ title: 'Timer done', body: `${clockText(t.length, { ceil: true })} is up.` });
    }, Math.min(wait + 20, 2 ** 31 - 1));
  }

  #trackMedia() {
    const tabs = this.#model.list();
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

  mediaTab() { return this.#media ? this.#model.list().find(t => t.id === this.#media) ?? null : null; }

  // The card for a tool: { el, update(now) }. update redraws only what moves.
  // tab: for media, the tab to control (issue #115); close(): closes the card.
  card(name, { tab = null, close = () => {} } = {}) {
    if (this.#lists[name]) return this.#lists[name]({ close, now: this.#now, changed: () => this.#events.emit('change') });
    switch (name) {
      case 'timer': return timerCard(this);
      case 'stopwatch': return stopwatchCard(this);
      case 'clock': return clockCard(this, () => this.#settings.get('notch.clockZone'));
      case 'media': return this.#mediaCard(tab ?? this.#media, close);
      case 'note': return this.#noteCard();
      default: return { el: h('div'), update() {} };
    }
  }

  // Controls for what a tab plays: go to it, previous, play or pause, next, and pin it to
  // the notch or close it (issue #115). Kept in step with the tab by update().
  #mediaCard(id, close) {
    const head = h('div', { class: 'vt-tool-head' }, icon('play'), h('span', { text: 'Media' }));
    const first = id ? this.#model.get(id) : null;
    if (!first) return { el: h('div', { class: 'vt-tool vt-tool-media' }, head, h('div', { class: 'vt-tool-sub vt-tool-empty', text: 'Nothing is playing.' })), update() {} };
    const tabs = this.#tabs;
    const stop = fn => e => { e.stopPropagation(); fn(); };
    const round = (name, label, fn) => h('button', { type: 'button', class: 'vt-tool-round', 'data-tool': name, title: label, 'aria-label': label, onclick: stop(fn) }, icon(name));
    const act = action => tabs.mediaAction?.(id, action);
    const art = h('span', { class: 'vt-tool-art' });
    const title = h('span', { class: 'vt-tool-title' });
    const sub = h('span', { class: 'vt-tool-sub' });
    // Paused, or muted where the page's sound could not be paused. The page's media state
    // knows first; the tab's sound mark lags a few seconds behind it.
    const paused = (t, info = tabs.mediaInfo?.(id)) => !!t?.muted || (typeof info?.playing === 'boolean' ? !info.playing : !t?.audible);
    let soon = 0;
    const press = action => { act(action); clearTimeout(soon); soon = setTimeout(() => update(), 180); };
    const toggle = round('pause', 'Pause', () => press(paused(this.#model.get(id)) ? 'play' : 'pause'));
    const pin = h('button', { type: 'button', class: 'vt-tool-btn', 'data-tool': 'notch', onclick: stop(() => { const t = this.#model.get(id); if (t) tabs.setNotch?.(id, !(t.notch > 0)); }) });
    // Volume: a slider, the wheel anywhere on it, and the speaker to mute and back.
    let volumeRow = null, slider = null, speaker = null, before = 1;
    if (tabs.canSetVolume) {
      slider = h('input', { class: 'vt-tool-volume', type: 'range', min: '0', max: '100', step: '1', 'aria-label': 'Volume' });
      const set = v => { const done = this.setVolume(id, v); if (done != null) { slider.value = String(Math.round(done * 100)); speaker.replaceChildren(icon(done ? 'speaker' : 'muted')); } };
      speaker = h('button', { type: 'button', class: 'vt-tool-icon', 'data-tool': 'mute', title: 'Mute', 'aria-label': 'Mute', onclick: stop(() => {
        const v = this.volumeOf(id);
        if (v) { before = v; set(0); } else set(before || 1);
      }) }, icon('speaker'));
      slider.addEventListener('input', () => set(Number(slider.value) / 100));
      volumeRow = h('div', { class: 'vt-tool-row vt-tool-volrow' }, speaker, slider);
      volumeRow.addEventListener('wheel', e => { e.preventDefault(); set(this.volumeOf(id) + (e.deltaY < 0 ? 0.05 : -0.05)); }, { passive: false });
      slider.value = String(Math.round(this.volumeOf(id) * 100));
      speaker.replaceChildren(icon(this.volumeOf(id) ? 'speaker' : 'muted'));
    }
    const el = h('div', { class: 'vt-tool vt-tool-media' }, head,
      h('button', { type: 'button', class: 'vt-tool-track', 'data-tool': 'go', title: 'Go to the tab', onclick: stop(() => { tabs.activate(id); close(); }) },
        art, h('span', { class: 'vt-tool-track-text' }, title, sub)),
      h('div', { class: 'vt-tool-row vt-tool-transport' }, round('previous', 'Previous', () => press('previous')), toggle, round('next', 'Next', () => press('next'))),
      volumeRow,
      h('div', { class: 'vt-tool-row vt-tool-tabrow' },
        tabs.setNotch ? pin : null,
        h('button', { type: 'button', class: 'vt-tool-btn vt-tool-danger', 'data-tool': 'close', onclick: stop(() => { tabs.close(id); close(); }) }, h('span', { text: 'Close tab' }))));
    let shown = '';
    const update = () => {
      const tab = this.#model.get(id);
      if (!tab) { close(); return; }
      const info = tabs.mediaInfo?.(id) ?? null;
      const stopped = paused(tab, info);
      const key = [tab.icon, tab.title, stopped, tab.notch > 0, info?.title, info?.artist].join('|');
      if (key === shown) return;
      shown = key;
      art.replaceChildren(iconTile(tab.icon || letterIcon(tab)));
      title.textContent = info?.title || tab.title || 'A tab';
      sub.textContent = info?.artist || siteOf(tab.url);
      toggle.replaceChildren(icon(stopped ? 'play' : 'pause'));
      toggle.dataset.tool = stopped ? 'play' : 'pause';
      toggle.title = stopped ? 'Play' : 'Pause';
      toggle.setAttribute('aria-label', toggle.title);
      pin.replaceChildren(h('span', { text: tab.notch > 0 ? 'Take off the notch' : 'Pin to the notch' }));
    };
    update();
    return { el, update, dispose: () => clearTimeout(soon) };
  }

  #noteCard() {
    const area = h('textarea', { class: 'vt-tool-note', rows: '5', maxlength: String(NOTE_MAX), placeholder: 'A note for later', 'aria-label': 'Note', spellcheck: 'true' });
    area.value = this.#prefs.get(NOTE_KEY, '') ?? '';
    area.addEventListener('input', () => {
      clearTimeout(this.#noteTimer);
      this.#noteTimer = setTimeout(() => this.#prefs.set(NOTE_KEY, area.value.slice(0, NOTE_MAX) || undefined), 400);
    });
    area.addEventListener('keydown', e => e.stopPropagation());
    const el = h('div', { class: 'vt-tool vt-tool-notecard' }, h('div', { class: 'vt-tool-head' }, icon('note'), h('span', { text: 'Note' })), area);
    return { el, update() {}, focus: () => area.focus() };
  }

  dispose() {
    for (const u of this.#unsubs) u();
    clearTimeout(this.#alarm);
    clearTimeout(this.#noteTimer);
  }
}
