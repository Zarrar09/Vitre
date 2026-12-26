// The downloads in the library (issues #158, #363), as one of its views (library-views.mjs): those on
// their way on top, then what came in by day, the kinds to choose from, and at the foot where it all
// goes.

import { h } from './dom.mjs';
import { RowList } from './row-list.mjs';
import { DownloadRows } from './download-rows.mjs';
import { KindBar } from './kind-bar.mjs';
import { FolderBar } from './folder-bar.mjs';
import { FILE_KINDS, transfersTogether } from '../core/downloads.mjs';
import { DownloadList } from '../core/library.mjs';

export class DownloadsView {
  id = 'downloads';
  name = 'Downloads';
  glyph = 'download';
  find = 'Search downloads';
  glides = true;
  #downloads; #seen;
  #rows;

  // leave(): closes the panel. visit(url), copy(text). seen(): they were looked at.
  constructor({ downloads, now, copy, visit, leave, seen }) {
    this.#downloads = downloads;
    this.#seen = seen;
    this.list = new DownloadList({ downloads, now });
    this.#rows = new DownloadRows({ downloads, now, leave, copy, visit, remove: d => this.list.remove(d) });
    this.top = new ComingIn({ list: this.list, rows: this.#rows, downloads, now });
    this.kinds = new KindBar({ kinds: FILE_KINDS, onPick: kind => this.#pick(kind) });
    this.bar = this.kinds.el;
    this.folder = downloads.folder ? new FolderBar({ downloads, leave }) : null;
    this.foot = this.folder?.el ?? null;
  }

  get empty() { return this.list.kind ? 'Nothing of this kind.' : 'Files you download show up here.'; }

  row = d => this.#rows.row(d);
  menu(d) { return this.#rows.menu(d); }
  removing(d) { return d.state === 'running' ? null : this.list.remove(d); }
  drag(d, dataTransfer) { return this.#downloads.drag(d.id, dataTransfer); }

  choices() {
    return [
      { label: 'Open downloads folder', run: () => this.#downloads.openFolder() },
      { label: 'Clear the list', run: () => this.list.clear() },
    ];
  }

  #pick(kind) {
    this.kinds.set(kind);
    this.list.only(kind);
  }

  start() {
    this.list.kind = null;
    this.kinds.set(null);
    this.folder?.read();
    this.#seen();
  }

  stop() {
    this.list.stop();
    this.#seen();   // what finished meanwhile was seen too
  }
}

// Those on their way, above the days: how fast they are together, and one press that holds them all.
class ComingIn {
  #list; #describe; #downloads; #now;
  #rows = new RowList();

  constructor({ list, rows, downloads, now }) {
    this.#list = list;
    this.#downloads = downloads;
    this.#now = now;
    this.#describe = d => rows.row(d, { landed: d.state === 'done' });
    this.sum = h('span', { class: 'vt-dl-sum' });
    this.all = h('button', { class: 'vt-lib-clear', type: 'button', onclick: () => this.#holdAll() });
    this.#rows.el.setAttribute('aria-label', 'Coming in');
    this.el = h('section', { class: 'vt-lib-day vt-dl-coming', hidden: true },
      h('div', { class: 'vt-lib-date' }, h('h3', { text: 'Coming in' }), this.sum, this.all),
      this.#rows.el);
  }

  get #moving() { return this.#list.under.filter(d => d.state === 'running'); }
  get #held() { return this.#list.under.filter(d => d.state === 'paused'); }

  draw() {
    const { under } = this.#list, can = this.#moving.filter(d => d.canPause).length > 1;
    this.el.hidden = !under.length;
    this.#rows.set(under, this.#describe);
    this.sum.textContent = transfersTogether(under, this.#now())?.line ?? '';
    this.all.hidden = !can && (this.#moving.length > 0 || this.#held.length < 2);
    this.all.textContent = can ? 'Pause all' : 'Go on with all';
  }

  #holdAll() {
    const moving = this.#moving.filter(d => d.canPause);
    for (const d of moving) this.#downloads.pause(d.id);
    if (!moving.length) for (const d of this.#held) this.#downloads.retry(d.id);
  }

  itemAt(target) { return this.#rows.itemAt(target); }
}
