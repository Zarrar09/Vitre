// What Vitre keeps about Firefox's downloads (issue #363): an id for each, what state it is in,
// and how fast it came in along the way.

import { SpeedTrail } from '../../core/speed-trail.mjs';

export const downloadName = d => d.target.path.split(/[\\/]/).pop();

export function downloadState(d) {
  if (!d.stopped) return 'running';
  if (d.succeeded) return d.target?.exists === false || d.deleted ? 'missing' : 'done';
  if (d.hasBlockedData || d.error?.becauseBlocked || d.error?.becauseBlockedByReputationCheck || d.error?.becauseBlockedByParentalControls) return 'blocked';
  if (d.error) return 'failed';
  if (d.canceled) return d.hasPartialData ? 'paused' : 'cancelled';
  return 'running';   // about to start
}

// The web page it came from, or ''.
function pageOf(d) {
  const { originalReferrer } = d.source.referrerInfo ?? {};
  return /^https?:/.test(originalReferrer?.spec) ? originalReferrer.spec : '';
}

export class DownloadBook {
  #now;
  #entries = new WeakMap();   // Firefox's download -> { id, state, loaded, movedAt, trail }
  #known = new Map();         // id -> a WeakRef to the download, for all that have an id
  #nextId = 1;

  constructor({ now = Date.now } = {}) { this.#now = now; }

  #entry(d) {
    let entry = this.#entries.get(d);
    if (!entry) this.#entries.set(d, entry = { id: '', state: '', loaded: 0, movedAt: 0, trail: new SpeedTrail() });
    return entry;
  }

  // Something about it changed. Returns whether that is all that did: it got further.
  note(d) {
    const entry = this.#entry(d), state = downloadState(d), loaded = d.currentBytes ?? 0, moved = loaded !== entry.loaded;
    const onlyFurther = state === 'running' && entry.state === state;
    if (moved || !onlyFurther) entry.movedAt = this.#now();
    if (state === 'running' && moved && d.speed > 0) entry.trail.add(d.hasProgress && d.totalBytes > 0 ? loaded / d.totalBytes : null, d.speed);
    Object.assign(entry, { state, loaded });
    return onlyFurther;
  }

  // As a DownloadInfo (src/core/host.mjs).
  info(d) {
    const entry = this.#entry(d), state = downloadState(d), { error } = d;
    if (!entry.id) {
      entry.id = `file-${this.#nextId++}`;
      this.#known.set(entry.id, new WeakRef(d));
    }
    return {
      id: entry.id, name: downloadName(d), url: d.source.url, page: pageOf(d), time: d.endTime || +d.startTime || 0, state,
      size: d.target.size, loaded: d.currentBytes ?? 0, total: d.hasProgress ? d.totalBytes : 0,
      speed: state === 'running' ? d.speed ?? 0 : 0, movedAt: entry.movedAt, trail: entry.trail,
      why: error?.becauseSourceFailed ? 'source' : error?.becauseTargetFailed ? 'target' : '',
      opens: !!d.launchWhenSucceeded,
      canPause: !d.stopped && !!d.hasPartialData,
      canRetry: typeof d.start === 'function' && !error?.becauseBlocked,
      canKeep: !!d.hasBlockedData,
    };
  }

  find(id) { return this.#known.get(id)?.deref(); }
}
