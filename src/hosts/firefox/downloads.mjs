import { Emitter } from '../../core/emitter.mjs';
import { matchesDownload } from '../../core/library.mjs';

// Downloads for the notch (issue #85): a moment when one starts in this window, how many are
// running, how far along they are together, and a moment when the last one finishes well. Read from
// Firefox's own download list through a view; progress is passed on only when its whole percent
// changes.
const HISTORY_FILES = 60;   // of earlier sessions, for a short list; a long one or a search reads all
const fileName = d => d.target.path.split(/[\\/]/).pop();

function downloadState(d) {
  if (!d.stopped) return 'running';
  if (d.succeeded) return d.target.exists === false || d.deleted ? 'missing' : 'done';
  if (d.hasBlockedData || d.error?.becauseBlocked || d.error?.becauseBlockedByReputationCheck || d.error?.becauseBlockedByParentalControls) return 'blocked';
  if (d.error) return 'failed';
  if (d.canceled) return d.hasPartialData ? 'paused' : 'cancelled';
  return 'running';   // about to start
}

export class FirefoxDownloads {
  #events = new Emitter('start', 'change', 'list');
  #running = new Set();
  #begun = new WeakSet();  // those that ran since this window opened, or were running then
  #watching = false;       // the list has told of what was in it before
  #arrived = false;        // one of those running together is on the disk
  #list = null;
  #last = '0:';
  #disposed = false;
  #win; #private; #types;
  #ids = new WeakMap();    // Firefox's download -> the id it has here
  #known = new Map();      // id -> a WeakRef to the download, for all that recent() gave
  #nextId = 1;
  #view = {
    onDownloadAdded: d => this.#change(d),
    onDownloadChanged: d => this.#change(d),
    onDownloadRemoved: d => { if (this.#running.has(d)) this.#over(d); else this.#events.emit('list'); },
  };

  // A private window has only its own downloads, and no other window has those.
  constructor(Downloads, { win = null, isPrivate = false } = {}) {
    this.#win = win;
    this.#private = isPrivate;
    this.#types = Downloads;
    Downloads.getList(isPrivate ? Downloads.PRIVATE : Downloads.PUBLIC).then(list => {
      if (this.#disposed) return null;
      this.#list = list;
      const added = list.addView(this.#view);
      this.#watching = true;
      return added;
    }).catch(() => {});
  }

  #change(d) {
    // Downloads from before, which the list replays when the view is added, change nothing.
    if (!d.stopped) this.#runs(d);
    else if (this.#running.has(d)) return this.#over(d);
    this.#emit(false);
    this.#events.emit('list');
  }

  // One that goes on after a pause is not a new one, and only the window in front is where it began.
  #runs(d) {
    this.#running.add(d);
    if (this.#begun.has(d)) return;
    this.#begun.add(d);
    if (this.#watching && this.#inFront()) this.#events.emit('start', { name: d.target?.path ? fileName(d) : '' });
  }

  #inFront() {
    const { BrowserWindowTracker } = this.#win?.ChromeUtils.importESModule('resource:///modules/BrowserWindowTracker.sys.mjs') ?? {};
    return !BrowserWindowTracker || BrowserWindowTracker.getTopWindow() === this.#win;
  }

  // One that was running stopped. They are done when the last of them is, if any arrived: that
  // one may as well have failed (issue #201).
  #over(d) {
    this.#running.delete(d);
    this.#arrived ||= !!d.succeeded;
    const last = this.#running.size === 0;
    this.#emit(last && this.#arrived);
    if (last) this.#arrived = false;
    this.#events.emit('list');
  }

  // Firefox keeps the files of earlier sessions with its history, which it reads the first
  // time it is asked; a private window has no history.
  async recent(limit, { check = false, query = '' } = {}) {
    if (!this.#list) return [];
    const list = this.#private ? this.#list : await this.#history(limit > HISTORY_FILES || !!query);
    const started = d => (d.stopped ? d.endTime || +d.startTime || 0 : Infinity);
    const fits = d => d.target?.path && (!query || matchesDownload({ name: fileName(d), url: d.source.url }, query));
    const latest = (await list.getAll()).filter(fits).sort((a, b) => started(b) - started(a)).slice(0, limit);
    if (check) await Promise.all(latest.map(d => d.succeeded && d.refresh?.()));
    return latest.map(d => this.#info(d));
  }

  #history(all) {
    const { DownloadHistory } = this.#win.ChromeUtils.importESModule('resource://gre/modules/DownloadHistory.sys.mjs');
    return DownloadHistory.getList({ type: this.#types.PUBLIC, ...(all ? {} : { maxHistoryResults: HISTORY_FILES }) });
  }

  #info(d) {
    let id = this.#ids.get(d);
    if (!id) {
      this.#ids.set(d, id = `file-${this.#nextId++}`);
      this.#known.set(id, new WeakRef(d));
    }
    return {
      id, name: fileName(d), url: d.source.url, time: d.endTime || +d.startTime || 0,
      size: d.target.size, loaded: d.currentBytes ?? 0, total: d.hasProgress ? d.totalBytes : 0,
      canRetry: typeof d.start === 'function' && !d.error?.becauseBlocked, state: downloadState(d),
    };
  }

  #find(id) { return this.#known.get(id)?.deref(); }

  // Firefox asks first when the file is a program, as from its own list.
  open(id) { const download = this.#find(id); if (download?.succeeded) this.#common().openDownload(download, { openWhere: 'tab' }); }

  show(id) {
    const download = this.#find(id);
    if (!download) return;
    const { FileUtils } = this.#win.ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs');
    this.#common().showDownloadedFile(new FileUtils.File(download.target.path));
  }

  cancel(id) {
    const download = this.#find(id);
    download?.cancel?.().then(() => download.removePartialData()).catch(() => {});
  }

  retry(id) { this.#find(id)?.start?.().catch(() => {}); }   // a failure shows in the list

  async remove(id) {
    const download = this.#find(id);
    if (download) await this.#common().deleteDownload(download);
  }

  // Firefox keeps a download in its list for the session, and in its history.
  async clear() {
    await this.#list?.removeFinished();
    const { history } = this.#win.PlacesUtils;
    if (!this.#private) await history.removeVisitsByFilter({ transition: history.TRANSITIONS.DOWNLOAD });
  }

  async openFolder() {
    const { FileUtils } = this.#win.ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs');
    new FileUtils.File(await this.#types.getPreferredDownloadsDirectory()).launch();
  }

  #common() { return this.#win.ChromeUtils.importESModule('moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs').DownloadsCommon; }

  #emit(done) {
    let current = 0, total = 0, known = true;
    for (const d of this.#running) {
      if (d.hasProgress && d.totalBytes > 0) { current += d.currentBytes; total += d.totalBytes; } else known = false;
    }
    const active = this.#running.size;
    const progress = active && known && total ? Math.min(1, current / total) : null;
    const key = `${active}:${progress === null ? '' : Math.floor(progress * 100)}`;
    if (!done && key === this.#last) return;
    this.#last = key;
    this.#events.emit('change', { active, progress, done });
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() {
    this.#disposed = true;
    // removeView returns a promise in some Firefox versions and nothing in others.
    this.#list?.removeView(this.#view)?.catch?.(() => {});
  }
}
