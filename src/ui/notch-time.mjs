// The notch's cards about time (issues #105 and #166): the timer, the stopwatch and the clock.
// Each takes the NotchTools they belong to, which has the state, and returns { el, width,
// update(now) }, where update redraws only what moves.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { wheelPicker } from './wheel-picker.mjs';
import { hands, numerals, setHands, setNumerals } from './clock-face.mjs';
import {
  TIMER_OFF, STOPWATCH_OFF, timerView, timerStart, timerPause, timerResume, timerAdd,
  stopwatchView, stopwatchStart, stopwatchPause, clockText, lengthText, timeParts, partsTime,
} from '../core/notch-tools.mjs';

const WIDTH = 320;
export const DIAL_RADIUS = 86;   // as large as it is drawn (notch-cards.css)
const SVG = 'http://www.w3.org/2000/svg';
const SECOND = 1000, MINUTE = 60 * SECOND;

const button = (label, run, cls = '') => h('button', { type: 'button', class: `vt-tool-btn ${cls}`.trim(), 'data-tool': label, onclick: e => { e.stopPropagation(); run(); } }, h('span', { text: label }));
const card = (name, glyph, title, ...parts) => h('div', { class: `vt-tool vt-tool-wide vt-tool-${name}` },
  h('div', { class: 'vt-tool-head' }, icon(glyph), h('span', { text: title })), ...parts);

// Time in large numerals, and how to set it.
function bigTime() {
  const face = numerals(), el = h('div', { class: 'vt-tool-big', role: 'timer' }, face);
  return { el, set: text => setNumerals(face, text) };
}

// A ring that empties. set(part): 0 to 1.
function ring() {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 180 180');
  svg.setAttribute('class', 'vt-dial-ring');
  svg.setAttribute('aria-hidden', 'true');
  const [, arc] = ['vt-dial-track', 'vt-dial-arc'].map(cls => {
    const circle = document.createElementNS(SVG, 'circle');
    for (const [k, v] of Object.entries({ class: cls, cx: 90, cy: 90, r: 84, pathLength: 1 })) circle.setAttribute(k, v);
    svg.append(circle);
    return circle;
  });
  return { el: svg, set(part) { arc.style.strokeDasharray = `${Math.max(0, Math.min(1, part))} 1`; } };
}

// Off, three wheels and a few times one click away; running, a ring around what is left.
export function timerCard(tools) {
  const now0 = () => tools.now();
  const big = bigTime();
  const sub = h('div', { class: 'vt-tool-sub' });
  const dial = ring();
  const running = h('div', { class: 'vt-dial' }, dial.el, h('div', { class: 'vt-dial-text' }, big.el, sub));

  const start = ms => { if (ms > 0) tools.startTimer(ms); };
  const picked = () => partsTime(wheels.map(w => w.value));
  const go = button('Start', () => start(picked()), 'vt-tool-primary');
  const ready = () => { go.disabled = !picked(); };
  const parts = timeParts(tools.lastTime);
  const wheels = [['Hours', 'h', 23], ['Minutes', 'min', 59], ['Seconds', 's', 59]]
    .map(([label, unit, max], i) => wheelPicker({ label, unit, max, value: parts[i], onchange: ready }));
  const picker = h('div', { class: 'vt-wheels', role: 'group', 'aria-label': 'Length' }, ...wheels.map(w => w.el));
  picker.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); start(picked()); } });
  ready();

  const body = h('div', { class: 'vt-tool-body' });
  const controls = h('div', { class: 'vt-tool-row vt-tool-even' });
  const el = card('timer', 'hourglass', 'Timer', body, controls);
  const views = {
    off: () => [picker, h('div', { class: 'vt-tool-row vt-tool-quick' }, ...tools.quickTimes.map(ms => button(lengthText(ms), () => start(ms), 'vt-tool-chip')))],
  };
  const buttons = {
    off: () => [go],
    running: () => [button('Reset', () => { tools.timer = TIMER_OFF; }), button('+1 min', () => { tools.timer = timerAdd(tools.timer, MINUTE, now0()); }), button('Pause', () => { tools.timer = timerPause(tools.timer, now0()); }, 'vt-tool-primary')],
    paused: () => [button('Reset', () => { tools.timer = TIMER_OFF; }), button('Resume', () => { tools.timer = timerResume(tools.timer, now0()); }, 'vt-tool-primary')],
    done: () => [button('+1 min', () => tools.snooze()), button('Repeat', () => { tools.timer = timerStart(tools.timer.length, now0()); }), button('Done', () => tools.dismissAlarm(), 'vt-tool-primary')],
  };
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  let shown = '';
  const update = (now = now0()) => {
    const timer = tools.timer;
    const view = timerView(timer, now);
    if (view.status !== 'off') {
      big.set(clockText(view.remaining, { ceil: true }));
      big.el.classList.toggle('vt-long', view.remaining >= 60 * MINUTE);
      sub.textContent = view.status === 'running' ? `Ends ${clock.format(timer.end)}` : view.status === 'paused' ? 'Paused' : `${lengthText(view.length)} is up`;
      dial.set(view.length ? view.remaining / view.length : 0);
    }
    if (shown === view.status) return;
    shown = view.status;
    body.replaceChildren(...(views[view.status]?.() ?? [running]));
    controls.replaceChildren(...buttons[view.status]());
  };
  update();
  return { el, width: WIDTH, update };
}

export function stopwatchCard(tools) {
  const big = bigTime();
  const controls = h('div', { class: 'vt-tool-row vt-tool-even' });
  const el = card('stopwatch', 'timer', 'Stopwatch', h('div', { class: 'vt-tool-face' }, big.el), controls);
  let shown = '';
  const update = (now = tools.now()) => {
    const view = stopwatchView(tools.watch, now);
    big.set(clockText(view.elapsed));
    if (shown === view.status) return;
    shown = view.status;
    const reset = button('Reset', () => { tools.watch = STOPWATCH_OFF; });
    if (view.status === 'running') controls.replaceChildren(reset, button('Pause', () => { tools.watch = stopwatchPause(tools.watch, tools.now()); }, 'vt-tool-primary'));
    else controls.replaceChildren(...(view.status === 'paused' ? [reset] : []), button(view.status === 'paused' ? 'Resume' : 'Start', () => { tools.watch = stopwatchStart(tools.watch, tools.now()); }, 'vt-tool-primary'));
  };
  update();
  return { el, width: WIDTH, update };
}

// zone(): the second time zone to show, or ''.
export function clockCard(tools, zone) {
  const big = bigTime(), face = hands({ ticks: true });
  const date = h('div', { class: 'vt-tool-sub' });
  const other = h('div', { class: 'vt-tool-zone' });
  const el = card('clock', 'clock', 'Clock', h('div', { class: 'vt-tool-face' }, big.el, face, date), other);
  const write = (options, now) => new Intl.DateTimeFormat(undefined, options).format(now);
  const update = (now = tools.now()) => {
    const time = tools.time(now), round = time.face === 'hands';
    big.el.hidden = round;
    face.hidden = !round;
    if (round) setHands(face, time); else big.set(write({ hour: 'numeric', minute: '2-digit' }, now));
    date.textContent = write({ weekday: 'long', day: 'numeric', month: 'long' }, now);
    const timeZone = zone();
    other.hidden = !timeZone;
    if (!timeZone) return;
    try {
      other.replaceChildren(h('span', { text: timeZone.split('/').pop().replaceAll('_', ' ') }), numerals(write({ hour: 'numeric', minute: '2-digit', timeZone }, now)));
    } catch { other.hidden = true; }
  };
  update();
  return { el, width: WIDTH, update };
}
