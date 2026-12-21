// What is said about a downloaded file, in the notch's card and wherever files are listed
// (issue #156). Pure.

import { siteOf } from './address.mjs';

const KINDS = [
  ['photo', /\.(jpe?g|png|gif|webp|avif|svg|bmp|ico|heic|tiff?)$/i],
  ['video', /\.(mp4|mkv|webm|mov|avi|m4v)$/i],
  ['music', /\.(mp3|flac|wav|ogg|m4a|opus|aac)$/i],
  ['archive', /\.(zip|rar|7z|tar|gz|xz|bz2|zst|iso)$/i],
  ['app', /\.(exe|msi|msix|dmg|deb|rpm|appimage|apk)$/i],
];

// The icon for a file by its name.
export const fileIcon = name => KINDS.find(([, kind]) => kind.test(name))?.[0] ?? 'document';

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

const OVER = { missing: 'Moved or deleted', failed: 'Failed', cancelled: 'Cancelled', blocked: 'Blocked, it may be harmful' };

// The line under a file's name. now: says how long ago it was too, where nothing else does.
export function downloadLine(d, now) {
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  if (d.state === 'running' || d.state === 'paused') {
    const far = d.total > 0 ? `${sizeText(d.loaded)} of ${sizeText(d.total)}` : d.loaded > 0 ? sizeText(d.loaded) : 'Starting';
    return join(d.state === 'paused' ? 'Paused' : '', far, siteOf(d.url));
  }
  return join(d.state === 'done' ? sizeText(d.size) : OVER[d.state], siteOf(d.url), now ? agoText(d.time, now) : '');
}
