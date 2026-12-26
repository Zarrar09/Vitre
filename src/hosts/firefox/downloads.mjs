import { Emitter } from '../../core/emitter.mjs';
import { fitsDownload } from '../../core/downloads.mjs';
import { DownloadBook, downloadName, downloadState } from './download-book.mjs';
import { DownloadFolder } from './download-folder.mjs';
import { DownloadPictures } from './download-pictures.mjs';

// Firefox's downloads for the notch and the library (issues #85, #156, #363): a moment when one
// starts in this window, how far along those running are together, a moment when the last one
// finishes well, and the list with all that can be done to what is in it. Read from Firefox's own
// download list through a view.
const HISTORY_FILES = 60;   // of earlier sessions, for a short list; a long one or a search reads all
const MOVE_MS = 200;        // several get further at once, and are told of together

export class FirefoxDownloads {
  #events = new Emitter('start', 'change', 'list', 'move');
  #running = new Set();
  #waiting = new Set();    // paused, also since an earlier session
  #begun = new WeakSet();  // those that ran since this window opened, or were running then
  #watching = false;       // the list has told of what was in it before
  #arrived = false;        // one of those running together is on the disk
  #list = null;
  #last = '0:';
  #moving = 0;             // the timer of the next 'move'
  #disposed = false;
  #win; #private; #types;
  #book = new DownloadBook();
  #pictures; #folder;
  #view = {
    onDownloadAdded: d => this.#change(d),
    onDownloadChanged: d => this.#change(d),
    onDownloadRemoved: d => { this.#waiting.delete(d); if (this.#running.has(d)) this.#over(d); else this.#events.emit('list'); },
  };

  // A private window has only its own downloads, and no other window has those.
  constructor(Downloads, { win = null, isPrivate = false } = {}) {
    this.#win = win;
    this.#private = isPrivate;
    this.#types = Downloads;
    this.#pictures = new DownloadPictures(win);
    this.#folder = new DownloadFolder(win, Downloads);
    Downloads.getList(isPrivate ? Downloads.PRIVATE : Downloads.PUBLIC).then(list => {
      if (this.#disposed) return null;
      this.#list = list;
      const added = list.addView(this.#view);
      this.#watching = true;
      return added;
    }).catch(() => {});
  }

  // ---- What Firefox tells of them

  #change(d) {
    const onlyFurther = this.#book.note(d);
    if (downloadState(d) === 'paused') this.#waiting.add(d); else this.#waiting.delete(d);
    // Downloads from before, which the list replays when the view is added, change nothing.
    if (!d.stopped) this.#runs(d);
    else if (this.#running.has(d)) return this.#over(d);
    this.#emit(false);
    if (onlyFurther) this.#moved(); else this.#events.emit('list');
  }

  #moved() {
    this.#moving ||= setTimeout(() => { this.#moving = 0; this.#events.emit('move'); }, MOVE_MS);
  }

  // One that goes on after a pause is not a new one, and only the window in front is where it began.
  #runs(d) {
    this.#running.add(d);
    if (this.#begun.has(d)) return;
    this.#begun.add(d);
    if (this.#watching && this.#inFront()) this.#events.emit('start', { name: d.target?.path ? downloadName(d) : '' });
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

  // Progress is passed on only when its whole percent changes.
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

  // ---- The list

  // Those on their way, the one that began last first.
  underWay() {
    return [...this.#running, ...this.#waiting].filter(d => d.target?.path)
      .sort((a, b) => (+b.startTime || 0) - (+a.startTime || 0)).map(d => this.#book.info(d));
  }

  // Firefox keeps the files of earlier sessions with its history, which it reads the first
  // time it is asked; a private window has no history.
  async recent(limit, { check = false, query = '', kind = null } = {}) {
    if (!this.#list) return [];
    const list = this.#private ? this.#list : await this.#history(limit > HISTORY_FILES || !!query || !!kind);
    const started = d => (d.stopped ? d.endTime || +d.startTime || 0 : Infinity);
    const fits = d => d.target?.path && fitsDownload({ name: downloadName(d), url: d.source.url }, { query, kind });
    const latest = (await list.getAll()).filter(fits).sort((a, b) => started(b) - started(a)).slice(0, limit);
    if (check) await Promise.all(latest.map(d => d.succeeded && d.refresh?.()));
    return latest.map(d => this.#book.info(d));
  }

  #history(all) {
    const { DownloadHistory } = this.#win.ChromeUtils.importESModule('resource://gre/modules/DownloadHistory.sys.mjs');
    return DownloadHistory.getList({ type: this.#types.PUBLIC, ...(all ? {} : { maxHistoryResults: HISTORY_FILES }) });
  }

  // ---- What is done to one

  #do(id, act) {
    const download = this.#book.find(id);
    return Promise.resolve(download && act(download)).catch(() => {});   // a failure shows in the list
  }

  // Firefox asks first when the file is a program, as from its own list.
  open(id) { this.#do(id, d => d.succeeded && this.#common().openDownload(d, { openWhere: 'tab' })); }
  show(id) { this.#do(id, d => this.#common().showDownloadedFile(this.#fileOf(d))); }

  // What came in stays, and it goes on from there. Where a site cannot do that, canPause is false.
  pause(id) { this.#do(id, d => d.cancel()); }
  retry(id) { this.#do(id, d => d.start?.()); }
  cancel(id) { this.#do(id, async d => { await d.cancel(); await d.removePartialData(); }); }

  openWhenDone(id, on) {
    this.#do(id, d => { d.launchWhenSucceeded = on; });
    this.#events.emit('move');
  }

  // Firefox's own question about a file that was held back, with why that was.
  keepAfterAll(id) {
    return this.#do(id, async d => {
      const { reputationCheckVerdict: verdict, becauseBlockedByReputationCheck } = d.error;
      const answer = await this.#common().confirmUnblockDownload({ verdict, becauseBlockedByReputationCheck, window: this.#win, dialogType: 'chooseUnblock' });
      if (answer === 'unblock') await d.unblock();
      if (answer === 'confirmBlock') await d.confirmBlock();
    });
  }

  remove(id) { return this.#do(id, d => this.#common().deleteDownload(d)); }
  deleteFile(id) { return this.#do(id, d => this.#common().deleteDownloadFiles(d, 2)); }   // 2: and forgets it

  // Firefox keeps a download in its list for the session, and in its history.
  async clear() {
    await this.#list?.removeFinished();
    const { history } = this.#win.PlacesUtils;
    if (!this.#private) await history.removeVisitsByFilter({ transition: history.TRANSITIONS.DOWNLOAD });
  }

  // ---- The files themselves

  hasPicture(name) { return DownloadPictures.has(name); }

  async picture(id) {
    const download = this.#book.find(id);
    return download?.succeeded ? this.#pictures.of(download.target.path, download.endTime ?? 0) : null;
  }

  // Puts the file into a drag. Only as a copy: moved out of its folder it would be gone from here.
  drag(id, dataTransfer) {
    const download = this.#book.find(id);
    if (!download?.succeeded) return false;
    const file = this.#fileOf(download);
    if (!file.exists()) return false;
    dataTransfer.mozSetDataAt('application/x-moz-file', file, 0);
    dataTransfer.setData('text/uri-list', this.#win.Services.io.newFileURI(file).spec);
    dataTransfer.effectAllowed = 'copy';
    return true;
  }

  folder() { return this.#folder.read(); }
  chooseFolder() { return this.#folder.choose(); }
  askEachTime(on) { this.#folder.askEachTime(on); }
  openFolder() { return this.#folder.open(); }

  #fileOf(d) {
    const { FileUtils } = this.#win.ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs');
    return new FileUtils.File(d.target.path);
  }

  #common() { return this.#win.ChromeUtils.importESModule('moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs').DownloadsCommon; }

  dispose() {
    this.#disposed = true;
    clearTimeout(this.#moving);
    // removeView returns a promise in some Firefox versions and nothing in others.
    this.#list?.removeView(this.#view)?.catch?.(() => {});
  }
}
