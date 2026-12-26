// How a downloaded file looks in a list and what can be done to it (issues #156, #363): the same in
// the library and in the notch, as rows for a RowList and entries for a menu.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { fileKind, downloadLine, isUnderWay, sizeText, transferLine } from '../core/downloads.mjs';
import { clockText } from '../core/days.mjs';

export class DownloadRows {
  #downloads; #now; #leave; #short; #copy; #visit; #remove;

  // downloads: a DownloadHost. leave(): closes what the list is in, before something else opens.
  // short: for a narrow place, where a file says when it came instead of from where. copy(text),
  // visit(url), remove(d): for the menu of a place that has one.
  constructor({ downloads, now, leave, short = false, copy = null, visit = null, remove = null }) {
    this.#downloads = downloads;
    this.#now = now;
    this.#leave = leave;
    this.#short = short;
    this.#copy = copy;
    this.#visit = visit;
    this.#remove = remove;
  }

  // landed: it came in a moment ago, and still stands where it was on its way.
  row(d, { landed = false } = {}) { return isUnderWay(d) ? this.#coming(d) : landed ? this.#landed(d) : this.#there(d); }

  #coming(d) {
    const part = d.total > 0 ? Math.min(1, d.loaded / d.total) : null;
    return {
      name: d.name, title: d.name, state: d.state, look: fileKind(d.name), tile: () => icon(fileKind(d.name)),
      line: transferLine(d, this.#now(), { short: this.#short }), aside: part === null ? '' : `${Math.floor(part * 100)} %`,
      trail: d.trail, part, actions: this.#actions(d),
    };
  }

  #landed(d) {
    return { ...this.#there(d), look: 'landed', tile: () => h('span', { class: 'vt-list-tick' }, icon('check')),
      state: 'landed', line: `Done \u00b7 ${sizeText(d.size)}`, aside: '', trail: d.trail, part: 1 };
  }

  #there(d) {
    const done = d.state === 'done';
    return {
      name: d.name, title: done ? `Open ${d.name}` : d.name, state: d.state, look: `${fileKind(d.name)} ${done}`, tile: () => this.#tile(d),
      line: downloadLine(d, this.#short ? this.#now() : undefined), aside: this.#short ? '' : clockText(d.time),
      run: done ? () => this.#open(d) : null, drags: done, actions: this.#actions(d),
    };
  }

  #open(d) { this.#leave(); this.#downloads.open(d.id); }

  // Its kind, and its own picture once there is one.
  #tile(d) {
    const kind = icon(fileKind(d.name));
    if (d.state === 'done' && this.#downloads.hasPicture(d.name)) {
      this.#downloads.picture(d.id).then(picture => {
        if (!picture) return;
        picture.classList.add('vt-list-picture');
        kind.replaceWith(picture);
      });
    }
    return kind;
  }

  // The buttons at the end of a row. quiet: only while the pointer is on the row.
  #actions(d) {
    const { id } = d, downloads = this.#downloads;
    const whenDone = !this.#short && { icon: 'open', label: 'Open when it is done', on: d.opens, quiet: !d.opens, run: () => downloads.openWhenDone(id, !d.opens) };
    const cancel = { icon: 'close', label: 'Cancel', run: () => downloads.cancel(id) };
    switch (d.state) {
      case 'running': return [whenDone, d.canPause && { key: 'hold', icon: 'pause', label: 'Pause', run: () => downloads.pause(id) }, cancel].filter(Boolean);
      case 'paused': return [whenDone, { key: 'hold', icon: 'play', label: 'Go on', run: () => downloads.retry(id) }, cancel].filter(Boolean);
      case 'done': return [{ icon: 'folder', label: 'Show in folder', run: () => { downloads.show(id); if (this.#short) this.#leave(); } }, this.#taken(d)].filter(Boolean);
      case 'blocked': return [d.canKeep && { icon: 'shield', label: 'Decide about it', run: () => downloads.keepAfterAll(id) }, this.#taken(d)].filter(Boolean);
      default: return [d.canRetry && { icon: 'reload', label: 'Try again', run: () => downloads.retry(id) }, this.#taken(d)].filter(Boolean);
    }
  }

  #taken(d) { return this.#remove && { icon: 'close', label: 'Remove from the list', run: () => this.#remove(d) }; }

  menu(d) {
    const done = d.state === 'done';
    return [
      done && { label: 'Open', run: () => this.#open(d) },
      ...this.#actions(d).map(({ label, run, on }) => ({ label, run, checked: on })),
      'separator',
      { label: 'Copy download link', run: () => this.#copy(d.url) },
      d.page && { label: 'Go to the page it came from', run: () => this.#visit(d.page) },
      done && 'separator',
      done && { label: 'Delete the file\u2026', ask: [{ label: 'Yes, delete it for good', run: () => this.#downloads.deleteFile(d.id) }, { label: 'No, keep it' }] },
    ].filter(Boolean);
  }
}
