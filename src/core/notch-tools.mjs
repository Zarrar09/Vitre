// The small tools the notch carries (issue #105): a timer, a stopwatch, a clock, the media
// that is playing and the way to the pad. Their state lives in settings, so every window shows the same
// timer and it survives a restart. Times are wall clock milliseconds, so nothing has to tick
// while no one is looking: what is left is worked out from the clock when it is drawn.

export const WIDGETS = ['downloads', 'extensions', 'timer', 'stopwatch', 'clock', 'note'];
export const WIDGET_LABELS = { downloads: 'Downloads', extensions: 'Extensions', timer: 'Timer', stopwatch: 'Stopwatch', clock: 'Clock', note: 'Notes' };
const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;
const USUAL_TIMES = [1, 5, 10, 25].map(m => m * MINUTE);
const QUICK = 4;

// The times offered one click away: the ones used last, then the usual ones, shortest first.
export function quickTimes(recent = []) {
  return [...new Set([...recent, ...USUAL_TIMES])].slice(0, QUICK).sort((a, b) => a - b);
}

// The times used last, with this one first.
export const usedTime = (recent, ms) => [ms, ...recent.filter(t => t !== ms)].slice(0, 2);

// A length as hours, minutes and seconds, and back.
export const timeParts = ms => [Math.floor(ms / HOUR), Math.floor((ms % HOUR) / MINUTE), Math.floor((ms % MINUTE) / SECOND)];
export const partsTime = ([h, m, s]) => h * HOUR + m * MINUTE + s * SECOND;

// A length in words: '5 min', '1 h', '45 s', and '1:30' or '1:05:00' where it takes two units.
export function lengthText(ms) {
  const [h, m, s] = timeParts(ms);
  if ([h, m, s].filter(Boolean).length > 1) return clockText(ms);
  return h ? `${h} h` : m ? `${m} min` : `${s} s`;
}

// Timer state: { end, left, length } in ms. Running: end > 0. Paused: left > 0. Off: both 0.
export function timerView({ end = 0, left = 0, length = 0 } = {}, now) {
  if (end > 0) {
    const remaining = end - now;
    return remaining > 0 ? { status: 'running', remaining, length } : { status: 'done', remaining: 0, length };
  }
  if (left > 0) return { status: 'paused', remaining: left, length };
  return { status: 'off', remaining: 0, length };
}

export const timerStart = (ms, now) => ({ end: now + ms, left: 0, length: ms });
export const timerPause = (t, now) => (t.end > 0 ? { end: 0, left: Math.max(0, t.end - now), length: t.length } : t);
export const timerResume = (t, now) => (t.left > 0 ? { end: now + t.left, left: 0, length: t.length } : t);
export const timerAdd = (t, ms, now) => {
  const view = timerView(t, now);
  if (view.status === 'running') return { ...t, end: t.end + ms, length: t.length + ms };
  if (view.status === 'paused') return { ...t, left: t.left + ms, length: t.length + ms };
  return timerStart(ms, now);
};
export const TIMER_OFF = Object.freeze({ end: 0, left: 0, length: 0 });

// A timer's ring runs through in its length. How long it takes for a step that is too small to see:
// it goes on in these, and nothing has to be drawn in between (issue #453).
const RING_STEP = 0.25;
export const ringStep = (length, radius) => length * RING_STEP / (2 * Math.PI * radius);

// Stopwatch state: { start, banked } in ms. Running: start > 0. Time shown: banked plus
// the time since start.
export function stopwatchView({ start = 0, banked = 0 } = {}, now) {
  if (start > 0) return { status: 'running', elapsed: banked + Math.max(0, now - start) };
  return { status: banked > 0 ? 'paused' : 'off', elapsed: banked };
}
export const stopwatchStart = (w, now) => (w.start > 0 ? w : { start: now, banked: w.banked ?? 0 });
export const stopwatchPause = (w, now) => (w.start > 0 ? { start: 0, banked: (w.banked ?? 0) + Math.max(0, now - w.start) } : w);
export const STOPWATCH_OFF = Object.freeze({ start: 0, banked: 0 });

// 65_000 -> '1:05', 3_725_000 -> '1:02:05'. Timers pass ceil, so 0.4 s left still reads 0:01.
export function clockText(ms, { ceil = false } = {}) {
  const total = Math.max(0, ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// What fits on the resting island: whole minutes while there are more than 99 seconds
// left ('25'), then seconds ('42'). The unit is in the label.
export function compactTime(ms, { ceil = false } = {}) {
  const s = Math.max(0, ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  if (s > 99 * 60) return { value: String(Math.floor(s / 3600)), unit: 'h' };
  if (s > 99) return { value: String(ceil ? Math.ceil(s / 60) : Math.floor(s / 60)), unit: 'm' };
  return { value: String(s), unit: 's' };
}

// How long until the next visible change, so a running timer redraws once per step and
// not on every frame.
export function nextTick(ms, { ceil = false } = {}) {
  const s = ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
  if (s > 99 && compactTime(ms, { ceil }).unit === 'm') {
    const into = ceil ? ms - (Math.ceil(ms / 60000) - 1) * 60000 : 60000 - (ms % 60000);
    return Math.max(250, Math.min(60000, into));
  }
  const into = ceil ? ms - (Math.ceil(ms / 1000) - 1) * 1000 : 1000 - (ms % 1000);
  return Math.max(50, Math.min(1000, into || 1000));
}

// The hour and the minutes, in the hours people use here, 12 or 24, and how far round the hands of
// a clock are, in degrees.
let faceFormat = null;
export function clockFace(now) {
  faceFormat ??= new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const part = type => faceFormat.formatToParts(now).find(p => p.type === type)?.value ?? '';
  const at = new Date(now), minutes = at.getMinutes();
  return {
    hour: part('hour').padStart(2, '0'), minute: part('minute').padStart(2, '0'),
    turns: { hour: (at.getHours() % 12) * 30 + minutes / 2, minute: minutes * 6 },
  };
}
