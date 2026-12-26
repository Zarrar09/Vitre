// What is said about a downloaded file, in the notch's card and wherever files are listed
// (issues #156, #363). Pure.

import { siteOf } from './address.mjs';
import { hasWords } from './words.mjs';

const ENDINGS = [
  ['photo', /\.(jpe?g|png|gif|webp|avif|svg|bmp|ico|heic|tiff?)$/i],
  ['video', /\.(mp4|mkv|webm|mov|avi|m4v)$/i],
  ['music', /\.(mp3|flac|wav|ogg|m4a|opus|aac)$/i],
  ['archive', /\.(zip|rar|7z|tar|gz|xz|bz2|zst|iso)$/i],
  ['app', /\.(exe|msi|msix|dmg|deb|rpm|appimage|apk)$/i],
];

// The kinds of files to choose from in a list, in the order they are shown. The id is the icon too.
export const FILE_KINDS = [
  { id: 'photo', name: 'Pictures' },
  { id: 'video', name: 'Videos' },
  { id: 'music', name: 'Music' },
  { id: 'document', name: 'Documents' },
  { id: 'archive', name: 'Archives' },
  { id: 'app', name: 'Apps' },
];

// The kind of a file by its name.
export const fileKind = name => ENDINGS.find(([, ending]) => ending.test(name))?.[0] ?? 'document';

// Whether a file is one of those asked for: every word that is typed in its name or its site, and
// of the kind, if any.
export function fitsDownload({ name, url }, { query = '', kind = null } = {}) {
  return (!kind || fileKind(name) === kind) && (!query || hasWords(`${name} ${siteOf(url)}`, query));
}

// On its way, whether it moves or waits for someone to let it go on.
export const isUnderWay = ({ state }) => state === 'running' || state === 'paused';

const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB'];

// 1536 is '1.5 KB'. Nothing for a size that is not known.
export function sizeText(bytes) {
  if (!(bytes >= 0)) return '';
  let n = bytes, unit = 0;
  while (n >= 1000 && unit < UNITS.length - 1) { n /= 1024; unit++; }
  return `${unit && n < 10 ? Math.round(n * 10) / 10 : Math.round(n)} ${UNITS[unit]}`;
}

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

// How long ago, the way people say it: by the day once the day is another one.
export function agoText(time, now) {
  const gone = now - time;
  if (!(time > 0) || gone < MINUTE) return 'just now';
  if (gone < HOUR) return `${Math.floor(gone / MINUTE)} min ago`;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (time >= midnight) return `${Math.floor(gone / HOUR)} h ago`;
  const days = Math.ceil((midnight - time) / DAY);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const date = new Date(time), year = date.getFullYear() !== new Date(now).getFullYear();
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) }).format(date);
}

const STILL = 5000;        // so long without a byte, and it says what it waits for

export const speedText = bytes => `${sizeText(Math.max(0, bytes))}/s`;

// How long something still takes, no more exact than anybody can know.
export function leftText(seconds) {
  if (!(seconds >= 0) || seconds > 7 * 24 * 3600) return '';
  if (seconds < 5) return 'almost there';
  if (seconds < 55) return `${Math.ceil(seconds / 5) * 5} s left`;
  const minutes = Math.ceil(seconds / 60 - 0.1);
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60), rest = Math.round((minutes % 60) / 10) * 10;
  return rest && rest < 60 && hours < 10 ? `${hours} h ${rest} min left` : `${rest === 60 ? hours + 1 : hours} h left`;
}

const join = (...parts) => parts.filter(Boolean).join(' \u00b7 ');
const isStill = (d, now) => d.movedAt > 0 && now - d.movedAt > STILL;

// Where a file on its way is: how fast it is, how long it takes, and how much of it there is.
// short: only what changes, for a narrow place.
export function transferLine(d, now, { short = false } = {}) {
  const site = siteOf(d.url), far = d.total > 0 ? `${sizeText(d.loaded)} of ${sizeText(d.total)}` : d.loaded > 0 ? sizeText(d.loaded) : '';
  if (d.state === 'paused') return join('Paused', far, short ? '' : site);
  if (isStill(d, now)) return join(site ? `Waiting for ${site}` : 'Waiting', far);
  if (!(d.speed > 0)) return join(far || 'Starting', short && far ? '' : site);
  const left = d.total > 0 ? leftText((d.total - d.loaded) / d.speed) : '';
  return join(speedText(d.speed), left, short && left ? '' : far, short ? '' : site);
}

// What several do together: { running, speed, line }, or null for fewer than two that run.
export function transfersTogether(list, now) {
  const running = list.filter(d => d.state === 'running');
  if (running.length < 2) return null;
  const moving = running.filter(d => !isStill(d, now)), speed = moving.reduce((sum, d) => sum + d.speed, 0);
  const known = running.every(d => d.total > 0), rest = running.reduce((sum, d) => sum + d.total - d.loaded, 0);
  return { running: running.length, speed, line: speed > 0 ? join(speedText(speed), known ? leftText(rest / speed) : '') : '' };
}

// Why there is no file, or none any more.
const OVER = { missing: 'Moved or deleted', cancelled: 'Cancelled', blocked: 'Blocked, it may be harmful' };
const FAILED = { source: 'The connection broke off', target: 'It could not be saved' };

// The line under a file's name once it is over. now: says how long ago that was too, where nothing
// else does.
export function downloadLine(d, now) {
  if (isUnderWay(d)) return transferLine(d, now);
  const said = d.state === 'done' ? sizeText(d.size) : d.state === 'failed' ? FAILED[d.why] ?? 'Failed' : OVER[d.state];
  return join(said, siteOf(d.url), now ? agoText(d.time, now) : '');
}
