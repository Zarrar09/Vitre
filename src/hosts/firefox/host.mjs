// Firefox host: the host contract (src/core/host.mjs) on top of gBrowser and Services.prefs.
// Runs inside a browser window (chrome://browser/content/browser.xhtml).

import { FirefoxTiles } from './tiles.mjs';
import { FirefoxSpaces } from './spaces.mjs';
import { Emitter } from '../../core/emitter.mjs';
import { requestPointer } from './pointer.mjs';
import { RELEASES_API } from '../../core/updates.mjs';
import { isHomePage, browserPage } from '../../core/address.mjs';
import { FirefoxExtensions } from './extensions.mjs';
import { FirefoxDocuments } from './documents.mjs';
import { FirefoxCursors } from './cursors.mjs';
import { MemoryDocuments } from '../../core/host.mjs';
import { matchesDownload } from '../../core/library.mjs';

const TAB_EVENTS = {
  TabOpen: 'open',
  TabClose: 'close',
  TabSelect: 'activate',
  TabMove: 'move',
  TabPinned: 'update',
  TabUnpinned: 'update',
  TabAttrModified: 'update',
  TabBrowserDiscarded: 'update',
  TabBrowserInserted: 'update',
  // A restored tab gets its saved values, its notch pin among them, just before this.
  SSTabRestoring: 'update',
};

// Where a tab's notch pin is kept: a SessionStore value saves it with the session, so it
// comes back after a restart (issue #115).
const NOTCH_KEY = 'vitre.notch';

const LOGO = 'chrome://branding/content/icon64.png';

// Firefox has a page's SVG icon drawn for the 16 pixels of its own tab strip. Vitre shows icons
// at up to 36 (issue #165), so it asks for a larger drawing.
const ICON_PX = 64;
export function sharpIcon(src) {
  return src.startsWith('moz-remote-image:') ? src.replace(/([?&](?:width|height)=)\d+/g, (_, name) => name + ICON_PX) : src;
}

export class FirefoxTabs {
  #win; #gBrowser; #tiles; #spaces;
  #ids = new WeakMap();
  #seen = new WeakMap();
  #opening = new WeakSet();   // tabs whose load has yet to be started by what opened them
  #byId = new Map();
  #seq = 0;
  #events = new Emitter();
  #listeners = [];

  // tiles: FirefoxTiles, which places the pages of a split window. spaces: FirefoxSpaces.
  constructor(win, { tiles = null, spaces = null } = {}) {
    this.#win = win;
    this.#gBrowser = win.gBrowser;
    this.#tiles = tiles;
    this.#spaces = spaces;
    // Switching hides and shows many tabs, so the list is read once, after it.
    if (spaces) this.#listeners.push(spaces.on('change', () => this.#emit('activate', this.#gBrowser.selectedTab)));
    const container = this.#gBrowser.tabContainer;
    for (const [type, mapped] of Object.entries(TAB_EVENTS)) {
      const fn = e => { if (mapped === 'open') this.#opens(e.target); this.#emit(mapped, e.target); };
      container.addEventListener(type, fn);
      this.#listeners.push(() => container.removeEventListener(type, fn));
    }
    // Splitting moves tabs without a tab event for each, so the whole list is read again.
    for (const type of ['SplitViewCreated', 'SplitViewTabChange', 'SplitViewRemoved']) {
      const fn = () => this.#emit('move', null);
      container.addEventListener(type, fn);
      this.#listeners.push(() => container.removeEventListener(type, fn));
    }
    // URL changes do not fire a tab event; a tabs progress listener catches them.
    const progress = {
      onLocationChange: (browser, webProgress) => {
        if (webProgress && webProgress.isTopLevel === false) return;
        const tab = this.#gBrowser.getTabForBrowser(browser);
        if (tab) this.#emit('update', tab);
      },
    };
    this.#gBrowser.addTabsProgressListener(progress);
    this.#listeners.push(() => this.#gBrowser.removeTabsProgressListener(progress));
  }

  get tiles() { return this.#tiles; }

  #id(tab) {
    let id = this.#ids.get(tab);
    if (!id) {
      id = `f${++this.#seq}`;
      this.#ids.set(tab, id);
      this.#seen.set(tab, Date.now());
      this.#byId.set(id, new WeakRef(tab));
    }
    return id;
  }

  #tab(id) {
    const tab = this.#byId.get(id)?.deref();
    return tab && !tab.closing && tab.isConnected ? tab : null;
  }

  #info(tab) {
    const browser = tab.linkedBrowser;
    const url = browser?.currentURI?.spec ?? '';
    const own = browserPage(url);
    return {
      id: this.#id(tab),
      url,
      title: own?.title ?? tab.label,
      // Firefox gives about:newtab its logo but the first tab's blank page none, so home
      // tabs go without, and every new tab looks the same (issue #109).
      // The browser's own pages carry Vitre's logo (issue #157).
      icon: isHomePage(url) ? '' : own ? LOGO : sharpIcon(tab.image || ''),
      pinned: tab.pinned,
      active: tab.selected,
      discarded: tab.hasAttribute('pending') || tab.hasAttribute('discarded'),
      // Firefox marks a tab busy from the start of a page load to its end and fires
      // TabAttrModified both times, so the model sees the load end.
      loading: !tab.hasAttribute('pending') && (tab.hasAttribute('busy') || this.#opening.has(tab) || this.#awaitsPage(tab)),
      audible: !!tab.soundPlaying,
      muted: !!tab.muted,
      sharing: tab.hasAttribute('sharing'),
      hasFormInput: this.#hasFormInput(tab, browser),
      lastAccessed: tab.selected ? Date.now() : this.#lastAccessed(tab),
      notch: this.#notch(tab),
      split: tab.splitview?.splitViewId || 0,
      space: this.#spaces?.spaceOf(tab) ?? '',
      away: !!this.#spaces?.isAway(tab),
      beside: !tab.selected && !!tab.splitview && tab.splitview === this.#gBrowser.selectedTab?.splitview,
    };
  }

  // Firefox tells of a new tab just before it starts loading its page (issue #144), so a tab
  // counts as loading until the code that opened it is done and the tab can be asked.
  #opens(tab) {
    this.#opening.add(tab);
    queueMicrotask(() => {
      this.#opening.delete(tab);
      if (!tab.closing && tab.isConnected) this.#emit('update', tab);
    });
  }

  // Whether a tab behind the others has yet to get its first page. Until that arrives its
  // address is only in the address bar, and unloading the tab would lose it.
  #awaitsPage(tab) {
    const browser = tab.linkedBrowser;
    return !tab.selected && !!browser?.userTypedValue && browser.currentURI?.spec === 'about:blank';
  }

  #notch(tab) {
    try { return Number(this.#win.SessionStore?.getCustomTabValue(tab, NOTCH_KEY)) || 0; } catch { return 0; }
  }

  // Pins a tab to the notch, or takes it off.
  setNotch(id, on) {
    const tab = this.#tab(id);
    const store = this.#win.SessionStore;
    if (!tab || !store || (this.#notch(tab) > 0) === on) return;
    if (on) store.setCustomTabValue(tab, NOTCH_KEY, String(Date.now()));
    else store.deleteCustomTabValue(tab, NOTCH_KEY);
    this.#emit('update', tab);
  }

  moveToSpace(id, space) { const tab = this.#tab(id); if (tab) this.#spaces?.take(tab, space); }

  // Several pages at once (issue #49, tiles.mjs). Puts a tab, or a new one, beside another, and
  // gives the id of the one that went there, which for a pinned tab is a copy of it.
  split(id, otherId = null) {
    const tab = this.#unpinned(this.#tab(id));
    const other = otherId ? this.#unpinned(this.#tab(otherId)) : this.#gBrowser.addTrustedTab('about:newtab', { inBackground: true });
    if (!tab || !other) return null;
    this.#tiles.add(tab, other);
    return this.#id(other);
  }

  leaveSplit(id) { const tab = this.#tab(id); if (tab) this.#tiles.leave(tab); }

  endSplit(id) { const tab = this.#tab(id); if (tab) this.#tiles.end(tab); }

  moveTile(id, direction) { const tab = this.#tab(id); if (tab) this.#tiles.move(tab, direction); }

  splitOf(id) {
    const split = this.#tab(id)?.splitview;
    return { ids: split ? split.tabs.map(t => this.#id(t)) : [id], layout: this.#tiles.layoutOf(split), most: this.#tiles.most };
  }

  // Firefox takes no pinned tab into a split, so its page opens again in a tab of its own.
  #unpinned(tab) {
    return tab?.pinned ? this.#gBrowser.duplicateTab(tab, true, { inBackground: true }) : tab;
  }

  // A tab opened in the background and never selected reports lastAccessed 0, which would
  // make it look idle since 1970 and get it unloaded at once. Count from when Vitre first
  // saw the tab instead.
  #lastAccessed(tab) {
    return Math.max(tab.lastAccessed || 0, this.#seen.get(tab) ?? 0);
  }

  // An unloaded tab has no page, and Firefox's getter throws for it instead of saying false.
  #hasFormInput(tab, browser) {
    if (!browser || tab.hasAttribute('pending')) return false;
    try {
      return !!browser.hasBeforeUnload;
    } catch {
      return false;
    }
  }

  #listed(tab) { return !tab.closing && !tab.hidden; }

  #emit(type, tab) {
    if (type === 'close') this.#byId.delete(this.#ids.get(tab));
    if (this.#spaces?.busy) return;
    this.#events.emit(type, tab ? this.#info(tab) : null);
  }

  list() {
    return [...this.#gBrowser.tabs].filter(t => this.#listed(t) || (!t.closing && this.#spaces?.isAway(t))).map(t => this.#info(t));
  }

  get(id) {
    const tab = this.#tab(id);
    return tab ? this.#info(tab) : null;
  }

  open({ url = 'about:newtab', background = false, index, pinned = false } = {}) {
    // Firefox calls the position tabIndex; an index option would be ignored.
    const tab = this.#gBrowser.addTrustedTab(url, { tabIndex: index, inBackground: background, pinned });
    if (!background) this.#gBrowser.selectedTab = tab;
    return this.#id(tab);
  }

  load(id, url) {
    const tab = this.#tab(id);
    if (!tab) return null;
    const triggeringPrincipal = tab.ownerDocument.defaultView.Services.scriptSecurityManager.getSystemPrincipal();
    tab.linkedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal });
    return id;
  }

  close(id) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.removeTab(tab, { animate: false });
  }

  activate(id) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.selectedTab = tab;
  }

  // Pauses the tab's media through Firefox's media controller, as the media keys do, so it
  // can be played again from the page; mutes where there is no controller.
  pauseMedia(id) {
    const tab = this.#tab(id);
    if (!tab) return;
    const controller = tab.linkedBrowser?.browsingContext?.mediaController;
    if (controller?.pause) controller.pause();
    else if (!tab.muted) tab.toggleMuteAudio?.();
  }

  // Play, pause, previous or next for the tab's media, through the controller the media
  // keys use (issue #105).
  mediaAction(id, action) {
    const tab = this.#tab(id);
    const c = tab?.linkedBrowser?.browsingContext?.mediaController;
    // Sound the media keys cannot reach, such as a game's Web Audio, is muted instead of
    // paused, and playing again unmutes it (issue #115).
    if (tab && action === 'play' && tab.muted) tab.toggleMuteAudio?.();
    if (tab && action === 'pause' && !c?.isActive) {
      if (!tab.muted) tab.toggleMuteAudio?.();
      return;
    }
    if (!c) return;
    const run = { play: () => c.play(), pause: () => c.pause(), previous: () => c.prevTrack(), next: () => c.nextTrack() }[action];
    try { run?.(); } catch { /* the page stopped controlling its media */ }
  }

  // What the page says is playing (its Media Session), or null. The artwork is left out:
  // drawing a page's remote image in the browser's own interface would load it from there.
  // playing is the controller's own state, which changes the moment the media pauses, where
  // Firefox keeps the tab's sound mark for a few seconds more; null when nothing is controlled.
  mediaInfo(id) {
    try {
      const c = this.#tab(id)?.linkedBrowser?.browsingContext?.mediaController;
      if (!c) return null;
      const playing = c.isActive ? c.isPlaying : null;
      let m = null;
      try { m = c.getMetadata(); } catch { /* no metadata while nothing is controlled */ }
      return { title: m?.title ?? '', artist: m?.artist ?? '', playing };
    } catch { return null; }
  }

  // Whether this Firefox lets the interface set a tab's volume (engine patch 0002). Without
  // it the notch leaves its volume out.
  get canSetVolume() {
    return typeof this.#win.MediaController?.prototype?.setVolume === 'function';
  }

  // Sets the volume of what the tab plays, 0 to 1, as the page's own slider would.
  setVolume(id, volume) {
    const c = this.#tab(id)?.linkedBrowser?.browsingContext?.mediaController;
    if (typeof c?.setVolume !== 'function') return false;
    try { c.setVolume(Math.min(1, Math.max(0, volume))); return true; } catch { return false; }
  }

  // A picture of the tab's page, the way Firefox's own tab hover preview takes one. An
  // unloaded tab has no page to draw, and a page the thumbnail actor does not cover is skipped.
  async preview(id, canvas) {
    const tab = this.#tab(id);
    const browser = tab?.linkedBrowser;
    if (!browser || tab.hasAttribute('pending') || !browser.browsingContext?.currentWindowGlobal) return false;
    try {
      await this.#win.PageThumbs.captureTabPreviewThumbnail(browser, canvas);
      return true;
    } catch {
      return false;
    }
  }

  // index counts listed tabs only, as list() does. Firefox counts hidden tabs too, so the
  // index is turned into a position in gBrowser.tabs next to the listed tab it refers to.
  move(id, index) {
    const tab = this.#tab(id);
    if (!tab) return;
    const all = [...this.#gBrowser.tabs];
    const rest = all.filter(t => t !== tab);
    const listed = rest.filter(t => this.#listed(t));
    if (!listed.length) return;
    const i = Math.max(0, index);
    const at = i < listed.length ? rest.indexOf(listed[i]) : rest.indexOf(listed.at(-1)) + 1;
    if (all.indexOf(tab) === at) return;
    this.#gBrowser.moveTabTo(tab, { tabIndex: at });
  }

  pin(id, pinned) {
    const tab = this.#tab(id);
    if (!tab) return;
    if (pinned) this.#gBrowser.pinTab(tab); else this.#gBrowser.unpinTab(tab);
  }

  // Firefox refuses some tabs (about: pages, tabs with an unload prompt), and one that has yet
  // to get its page is refused here. The tab's state is saved first: Firefox collects it with
  // some delay, and a tab unloaded before that comes back blank. Report what happened.
  async discard(id) {
    const unloaded = tab => tab.hasAttribute('pending') || tab.hasAttribute('discarded');
    const free = () => { const tab = this.#tab(id); return tab && !tab.selected && !unloaded(tab) && !this.#awaitsPage(tab) ? tab : null; };
    if (!free()) return false;
    await this.#gBrowser.prepareDiscardBrowser(free());
    const tab = free();   // it may have been opened or closed meanwhile
    if (!tab) return false;
    this.#gBrowser.discardBrowser(tab);
    return unloaded(tab);
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { for (const off of this.#listeners) off(); this.#tiles?.dispose(); }
}

// Values are stored as JSON strings under vitre.* so any type round trips.
export class FirefoxPrefs {
  #prefs; #prefix; #events = new Emitter(); #observer;

  constructor(Services, prefix = 'vitre.') {
    this.#prefs = Services.prefs;
    this.#prefix = prefix;
    this.#observer = { observe: (_s, _t, name) => {
      const key = name.slice(prefix.length);
      this.#events.emit(key, this.get(key));
    } };
    this.#prefs.addObserver(prefix, this.#observer);
  }

  get(key, fallback) {
    const name = this.#prefix + key;
    if (this.#prefs.getPrefType(name) !== this.#prefs.PREF_STRING) return fallback;
    try { return JSON.parse(this.#prefs.getStringPref(name)); } catch { return fallback; }
  }

  set(key, value) {
    const name = this.#prefix + key;
    if (value === undefined) this.#prefs.clearUserPref(name);
    else this.#prefs.setStringPref(name, JSON.stringify(value));
  }

  on(key, fn) { return this.#events.on(key, fn); }

  dispose() { this.#prefs.removeObserver(this.#prefix, this.#observer); }
}

// Native save and open dialogs. A download link or file input in the browser chrome is not
// a reliable way to move files, so settings export and import go through nsIFilePicker.
export class FirefoxFiles {
  #win;

  constructor(win) { this.#win = win; }

  async #pick(mode, name) {
    const win = this.#win;
    const Ci = win.Ci ?? win.Components.interfaces;
    const Cc = win.Cc ?? win.Components.classes;
    const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
    const save = mode === 'save';
    fp.init(win.browsingContext, save ? 'Save Vitre file' : 'Open Vitre file', save ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen);
    fp.appendFilter('JSON', '*.json');
    if (name) fp.defaultString = name;
    const result = await new Promise(resolve => fp.open(resolve));
    return result === Ci.nsIFilePicker.returnCancel ? null : fp.file.path;
  }

  // Resolves to true when written, false when the dialog was cancelled.
  async save(name, text) {
    const path = await this.#pick('save', name);
    if (!path) return false;
    await this.#win.IOUtils.writeUTF8(path, text);
    return true;
  }

  // Resolves to the file text, or null when the dialog was cancelled.
  async open() {
    const path = await this.#pick('open');
    return path ? this.#win.IOUtils.readUTF8(path) : null;
  }

  // Asks for a photo. Resolves to its { path, ext }, or null when the dialog was cancelled;
  // throws with a message to show when the file will not do.
  async #photo(title) {
    const win = this.#win;
    const Ci = win.Ci ?? win.Components.interfaces;
    const Cc = win.Cc ?? win.Components.classes;
    const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
    fp.init(win.browsingContext, title, Ci.nsIFilePicker.modeOpen);
    fp.appendFilter('Photos', '*.jpg; *.jpeg; *.png; *.webp; *.avif');
    const result = await new Promise(resolve => fp.open(resolve));
    if (result === Ci.nsIFilePicker.returnCancel) return null;
    const { path } = fp.file;
    const ext = path.match(/\.(jpe?g|png|webp|avif)$/i)?.[1].toLowerCase().replace('jpeg', 'jpg');
    if (!ext) throw refuse('Use a JPEG, PNG, WebP or AVIF photo');
    if ((await win.IOUtils.stat(path)).size > MAX_PHOTO) throw refuse('That photo is over 40 MB');
    return { path, ext };
  }

  // Keeps a file in a folder of the profile, as the only one there. write(target) puts it there.
  async #keep(folder, name, write) {
    const { IOUtils, PathUtils } = this.#win;
    const dir = PathUtils.join(PathUtils.profileDir, folder);
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    const target = PathUtils.join(dir, name);
    await write(target);
    for (const old of await IOUtils.getChildren(dir)) if (old !== target) await IOUtils.remove(old).catch(() => {});
    return name;
  }

  #kept(folder, name) {
    const { PathUtils } = this.#win;
    return PathUtils.toFileURI(PathUtils.join(PathUtils.profileDir, folder, name));
  }

  // A photo for the background (issue #100). It is copied into the profile, so it stays when
  // the original moves. Resolves to its file name for the appearance.backgroundImage setting.
  async pickImage() {
    const photo = await this.#photo('Choose a background photo');
    return photo && this.#keep(BACKGROUNDS, `background-${Date.now()}.${photo.ext}`, target => this.#win.IOUtils.copy(photo.path, target));
  }

  // The address of a photo pickImage kept, or null for anything else.
  imageUrl(name) { return BACKGROUND_NAME.test(name ?? '') ? this.#kept(BACKGROUNDS, name) : null; }

  // A photo for the profile button (issue #119): its middle square, made small once and kept in
  // the profile. Resolves to its file name for the profile.picture setting.
  async pickPicture() {
    const photo = await this.#photo('Choose your picture');
    if (!photo) return null;
    const win = this.#win;
    const bitmap = await win.createImageBitmap(new win.Blob([await win.IOUtils.read(photo.path)])).catch(() => { throw refuse('That file could not be read as a photo'); });
    const { width, height } = bitmap, side = Math.min(width, height);
    const canvas = new win.OffscreenCanvas(PICTURE_SIZE, PICTURE_SIZE), ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (width - side) / 2, (height - side) / 2, side, side, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
    bitmap.close();
    const small = await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer();
    return this.#keep(PICTURES, `picture-${Date.now()}.webp`, target => win.IOUtils.write(target, new win.Uint8Array(small)));
  }

  // The address of a photo pickPicture kept, or null for anything else.
  pictureUrl(name) { return PICTURE_NAME.test(name ?? '') ? this.#kept(PICTURES, name) : null; }
}

// Each is a folder in the profile, and what its files are called.
const BACKGROUNDS = 'vitre-backgrounds', BACKGROUND_NAME = /^background-\d+\.(jpg|png|webp|avif)$/;
const PICTURES = 'vitre-pictures', PICTURE_NAME = /^picture-\d+\.webp$/;
const PICTURE_SIZE = 128;
const MAX_PHOTO = 40 * 1024 * 1024;
const refuse = reason => Object.assign(new Error(reason), { reason });

// This build's version and the latest Vitre release. A Vitre only release on the same engine
// sets the vitre.revision default pref, which makes the version "153.9.0-1".
export function firefoxRelease(win, prefs) {
  const revision = Math.max(0, Math.floor(Number(prefs.get('revision', 0)) || 0));
  return {
    version: `${win.Services.appinfo.version}${revision ? `-${revision}` : ''}`,
    async latest() {
      const res = await win.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store' });
      return res.ok ? res.json() : null;
    },
  };
}

// Bookmarks through PlacesUtils, so sync, import and the Library window all see the same
// data. Folders are fetched one level at a time when asked for; icons are page-icon: URLs,
// which Firefox answers from its favicon cache without fetching anything.
// It gives the 16 pixel icon unless asked for a size, and tiles are drawn larger than that.
const pageIcon = url => (/^(https?|file|ftp):/.test(url) ? `page-icon:${url}#size=64` : '');
const BOOKMARK_TOPICS = ['bookmark-added', 'bookmark-removed', 'bookmark-moved', 'bookmark-title-changed', 'bookmark-url-changed', 'favicon-changed'];
const PREVIEW_LOOKS_AT = 6;   // of a folder's items, to find the few bookmarks its pile shows

export class FirefoxBookmarks {
  #places; #tabs; #events = new Emitter(); #listener; #transactions;
  #withIcon = new Set();    // addresses known to have an icon
  #iconless = new Map();    // address without one yet -> the folder it was seen in

  // transactions(): Firefox's PlacesTransactions, loaded when something is first removed.
  constructor(PlacesUtils, tabs, transactions = null) {
    this.#places = PlacesUtils;
    this.#tabs = tabs;
    this.#transactions = transactions;
    const b = PlacesUtils.bookmarks;
    this.roots = { toolbar: b.toolbarGuid, menu: b.menuGuid, other: b.unfiledGuid };
    this.#listener = events => {
      const folders = new Set(), removed = [], added = [];
      for (const e of events) {
        if (e.type === 'favicon-changed') {
          const folder = this.#iconless.get(e.url);
          if (folder) { this.#iconless.delete(e.url); folders.add(folder); }
          continue;
        }
        if (e.isTagging) continue;
        if (e.parentGuid) folders.add(e.parentGuid);
        if (e.oldParentGuid) folders.add(e.oldParentGuid);
        if (e.type === 'bookmark-removed') removed.push(e.guid);
        if (e.type === 'bookmark-added' && e.url) added.push({ id: e.guid, parentId: e.parentGuid, url: e.url });
      }
      if (folders.size || removed.length) this.#events.emit('change', { folders: [...folders], removed, added });
    };
    PlacesUtils.observers.addListener(BOOKMARK_TOPICS, this.#listener);
  }

  #node(r) {
    const b = this.#places.bookmarks;
    const url = r.url ? String(r.url.href ?? r.url) : '';
    const type = r.type === b.TYPE_FOLDER ? 'folder' : r.type === b.TYPE_SEPARATOR ? 'separator' : 'bookmark';
    return { id: r.guid, parentId: r.parentGuid, index: r.index, type, title: r.title ?? '', url, icon: pageIcon(url), childCount: r.childCount ?? 0 };
  }

  async children(folderId) {
    const out = [];
    await this.#places.bookmarks.fetch({ parentGuid: folderId }, r => out.push(this.#node(r)));
    return this.#checkIcons(out.sort((x, y) => x.index - y.index));
  }

  // The first few are asked for by place, so a folder of thousands is not read for its pile.
  async preview(folderId, limit = 3) {
    const found = await Promise.all(Array.from({ length: PREVIEW_LOOKS_AT }, (_, index) =>
      this.#places.bookmarks.fetch({ parentGuid: folderId, index }).catch(() => null)));
    return this.#checkIcons(found.filter(Boolean).map(r => this.#node(r)).filter(n => n.type === 'bookmark').slice(0, limit));
  }

  // Firefox draws the same globe for every page it has no icon for. Those get '' instead, so
  // each is drawn with its own letter, until the page's icon arrives.
  async #checkIcons(nodes) {
    const { favicons } = this.#places;
    if (!favicons?.getFaviconForPage) return nodes;
    await Promise.all(nodes.map(async n => {
      if (!n.icon || this.#withIcon.has(n.url)) return;
      const icon = await Promise.resolve().then(() => favicons.getFaviconForPage(this.#places.toURI(n.url))).catch(() => null);
      if (icon) { this.#withIcon.add(n.url); return; }
      this.#iconless.set(n.url, n.parentId);
      n.icon = '';
    }));
    return nodes;
  }

  async get(id) {
    const r = await this.#places.bookmarks.fetch(id);
    return r ? this.#node(r) : null;
  }

  async insert({ parentId, url, title = '', index }) {
    const b = this.#places.bookmarks;
    const r = await b.insert({ parentGuid: parentId, url, title, index: index ?? b.DEFAULT_INDEX });
    return r.guid;
  }

  async createFolder({ parentId, title = '', index }) {
    const b = this.#places.bookmarks;
    const r = await b.insert({ parentGuid: parentId, type: b.TYPE_FOLDER, title, index: index ?? b.DEFAULT_INDEX });
    return r.guid;
  }

  async move(id, { parentId, index }) {
    await this.#places.bookmarks.update({ guid: id, parentGuid: parentId, index: index ?? this.#places.bookmarks.DEFAULT_INDEX });
  }

  async rename(id, title) { await this.#places.bookmarks.update({ guid: id, title }); }

  // Through Firefox's own undo history, so undoing brings back tags, dates and all that was
  // in a folder. It only undoes this removal, never something done after it.
  async remove(id) { return this.#removeAll([id]); }

  async removePage(url) {
    const guids = [];
    await this.#places.bookmarks.fetch({ url }, b => guids.push(b.guid));
    return guids.length ? this.#removeAll(guids) : null;
  }

  async #removeAll(guids) {
    const history = this.#transactions();
    const removal = history.Remove({ guids });
    await removal.transact();
    return async () => { if (history.topUndoEntry?.includes(removal)) await history.undo(); };
  }

  // Bookmarklets and place: queries do not open as pages, so they are skipped.
  async open(id, { background = false, index, pinned = false, tab = null } = {}) {
    const node = await this.get(id);
    if (!node?.url || /^(javascript|place):/i.test(node.url)) return null;
    if (tab) return this.#tabs.load(tab, node.url);
    return this.#tabs.open({ url: node.url, background, index, pinned });
  }

  // Places' own matching, the same as for bookmarks in the address bar.
  async search(query, limit = 20) {
    const found = await this.#places.bookmarks.search(query);
    return this.#checkIcons(found.filter(r => r.url).slice(0, limit).map(r => this.#node(r)));
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { this.#places.observers.removeListener(BOOKMARK_TOPICS, this.#listener); }
}

// Visited pages through Places' own matching, as the address bar finds them: each word of
// the query must start a word of the title or URL. Read only, best first by frecency.
const MICROSECONDS = 1000;   // Firefox keeps the times of visits in these
// Left out: what was in a frame, and downloads, which have a list of their own.
const NOT_PAGES = ['EMBED', 'DOWNLOAD', 'FRAMED_LINK'];

export class FirefoxHistory {
  #places; #ac;

  constructor(PlacesUtils, Ci, { isPrivate = false } = {}) {
    this.#places = PlacesUtils;
    this.#ac = Ci.mozIPlacesAutoComplete;
    this.kept = !isPrivate;
  }

  get #matching() { return { match: this.#ac.MATCH_BOUNDARY, behavior: this.#ac.BEHAVIOR_HISTORY }; }

  async #ask(sql, values) {
    const db = await this.#places.promiseLargeCacheDBConnection();
    return db.executeCached(sql, values);
  }

  #page(row) {
    const url = row.getResultByName('url');
    return { url, title: row.getResultByName('title') ?? '', icon: pageIcon(url) };
  }

  async search(query, limit = 20) {
    if (!String(query ?? '').trim()) return [];
    const rows = await this.#ask(`
      SELECT h.url, h.title FROM moz_places h
      WHERE h.hidden = 0 AND h.visit_count > 0 AND h.frecency <> 0
        AND AUTOCOMPLETE_MATCH(:query, h.url, h.title, NULL, h.visit_count, h.typed, 0, NULL, :match, :behavior, NULL)
      ORDER BY h.frecency DESC
      LIMIT :limit`, { query, ...this.#matching, limit });
    return rows.map(row => this.#page(row));
  }

  // Both ways go down an index by date, so a part costs the same however long the history is.
  async visits({ query = '', before = null, limit }) {
    if (!this.kept) return { items: [], next: null };
    const until = before ?? Number.MAX_SAFE_INTEGER;
    const rows = query ? await this.#ask(`
      SELECT h.url, h.title, h.last_visit_date AS date FROM moz_places h
      WHERE h.last_visit_date < :until AND h.hidden = 0
        AND AUTOCOMPLETE_MATCH(:query, h.url, h.title, NULL, h.visit_count, h.typed, 0, NULL, :match, :behavior, NULL)
      ORDER BY h.last_visit_date DESC
      LIMIT :limit`, { until, query, ...this.#matching, limit }) : await this.#ask(`
      SELECT h.url, h.title, v.visit_date AS date FROM moz_historyvisits v
      JOIN moz_places h ON h.id = v.place_id
      WHERE v.visit_date < :until AND h.hidden = 0 AND v.visit_type NOT IN (${NOT_PAGES.map(t => Number(this.#places.history.TRANSITIONS[t])).join()})
      ORDER BY v.visit_date DESC
      LIMIT :limit`, { until, limit });
    const date = row => row.getResultByName('date');
    return {
      items: rows.map(row => ({ ...this.#page(row), time: Math.floor(date(row) / MICROSECONDS) })),
      next: rows.length < limit ? null : date(rows.at(-1)),
    };
  }

  remove(url) { return this.#places.history.remove(url); }
  removeSite(host) { return this.#places.history.removeByFilter({ host }); }
  removeBetween(from, to) {
    return this.#places.history.removeVisitsByFilter({ beginDate: new Date(from), endDate: new Date(Math.min(to, Date.now() + 1000)) });
  }
}

// How the glass looks over the background Vitre paints around the page (issues #86 and
// #100). The window itself is never see-through: other apps and the desktop never show in
// it, so every system gets every look. Clear shows the background sharp, frosted blurs it
// in the window, and solid is for reduced transparency. Vitre once asked Windows for an
// acrylic backdrop for frosted; that is undone where it was set.
const PAGE_FILLS = 'inDOMFullscreen';
const ACRYLIC = 2; // widget.windows.mica.toplevel-backdrop: DWMSBT_TRANSIENTWINDOW

export class FirefoxWindow {
  #win;
  constructor(win) { this.#win = win; }

  get backdrops() { return ['clear', 'frosted', 'solid']; }

  // Returns the look in use.
  setBackdrop(kind) {
    const { Services, document: doc } = this.#win;
    const use = this.backdrops.includes(kind) ? kind : 'solid';
    const prefs = Services.prefs;
    if (Services.appinfo.OS === 'WINNT' && prefs.prefHasUserValue('widget.windows.mica')
      && prefs.getBoolPref('widget.windows.mica') && prefs.getIntPref('widget.windows.mica.toplevel-backdrop', 0) === ACRYLIC) {
      // Only undo what Vitre set; a system backdrop chosen by hand stays.
      prefs.clearUserPref('widget.windows.mica');
      prefs.clearUserPref('widget.windows.mica.toplevel-backdrop');
    }
    doc.documentElement.setAttribute('vitre-backdrop', use);
    return use;
  }

  // The window buttons. Closing goes through Firefox, which asks first when several tabs
  // would close.
  minimize() { this.#win.minimize(); }
  toggleMaximize() {
    const w = this.#win;
    if (w.fullScreen) w.fullScreen = false;
    else if (w.windowState === w.STATE_MAXIMIZED) w.restore();
    else w.maximize();
  }
  close() {
    const w = this.#win;
    if (w.BrowserCommands?.tryToCloseWindow) w.BrowserCommands.tryToCloseWindow();
    else w.close();
  }
  get maximized() { return !!this.#win.fullScreen || this.#win.windowState === this.#win.STATE_MAXIMIZED; }

  // A site's popup has the size the site asked for, and keeps it. A window that is not on the
  // screen yet cannot fill it, so a new one waits until Firefox has it up.
  async fillScreen() {
    if (!this.#win.toolbar?.visible) return;
    await this.#win.delayedStartupPromise;
    if (!this.#win.closed) this.#win.fullScreen = true;
  }

  // Firefox marks its window while a page has the screen to itself, after F11 as well, when the
  // window itself does not change.
  get pageFills() { return !!this.#win.document?.documentElement.hasAttribute(PAGE_FILLS); }

  on(type, fn) {
    if (type !== 'change') return () => {};
    const handler = () => fn();
    this.#win.addEventListener('sizemodechange', handler);
    const marks = this.#win.document && new this.#win.MutationObserver(handler);
    marks?.observe(this.#win.document.documentElement, { attributes: true, attributeFilter: [PAGE_FILLS] });
    return () => { this.#win.removeEventListener('sizemodechange', handler); marks?.disconnect(); };
  }
}

// Back, forward, reload and home for the selected tab, through Firefox's own commands so
// they behave exactly like the toolbar buttons. Firefox keeps the disabled state of its
// Back and Forward commands in step with the selected tab, so watching those two is
// enough to know when to look again.
export class FirefoxNav {
  #win;
  #events = new Emitter();
  #observer = null;

  constructor(win) {
    this.#win = win;
    const commands = ['Browser:Back', 'Browser:Forward'].map(id => win.document.getElementById(id)).filter(Boolean);
    if (commands.length && win.MutationObserver) {
      this.#observer = new win.MutationObserver(() => this.#events.emit('change'));
      for (const el of commands) this.#observer.observe(el, { attributes: true, attributeFilter: ['disabled'] });
    }
  }

  back() { this.#win.BrowserCommands.back(); }
  forward() { this.#win.BrowserCommands.forward(); }
  reload() { this.#win.BrowserCommands.reload(); }
  home() { this.#win.BrowserCommands.home(); }

  state() {
    const b = this.#win.gBrowser;
    return { canGoBack: !!b?.canGoBack, canGoForward: !!b?.canGoForward };
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { this.#observer?.disconnect(); }
}

// Downloads for the notch (issue #85): how many are running, how far along they are together,
// and a moment when the last one finishes well. Read from Firefox's own download list through
// a view; progress is passed on only when its whole percent changes.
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
  #events = new Emitter();
  #running = new Set();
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
    onDownloadRemoved: d => { if (this.#running.delete(d)) this.#emit(false); this.#events.emit('list'); },
  };

  // A private window has only its own downloads, and no other window has those.
  constructor(Downloads, { win = null, isPrivate = false } = {}) {
    this.#win = win;
    this.#private = isPrivate;
    this.#types = Downloads;
    Downloads.getList(isPrivate ? Downloads.PRIVATE : Downloads.PUBLIC).then(list => {
      if (this.#disposed) return null;
      this.#list = list;
      return list.addView(this.#view);
    }).catch(() => {});
  }

  #change(d) {
    const was = this.#running.has(d);
    if (d.stopped) this.#running.delete(d); else this.#running.add(d);
    // Downloads from before, which the list replays when the view is added, change nothing.
    this.#emit(was && d.stopped && !!d.succeeded && this.#running.size === 0);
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
  open(id) { const d = this.#find(id); if (d?.succeeded) this.#common().openDownload(d, { openWhere: 'tab' }); }

  show(id) {
    const d = this.#find(id);
    if (!d) return;
    const { FileUtils } = this.#win.ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs');
    this.#common().showDownloadedFile(new FileUtils.File(d.target.path));
  }

  cancel(id) {
    const d = this.#find(id);
    d?.cancel?.().then(() => d.removePartialData()).catch(() => {});
  }

  retry(id) { this.#find(id)?.start?.().catch(() => {}); }   // a failure shows in the list

  async remove(id) {
    const d = this.#find(id);
    if (d) await this.#common().deleteDownload(d);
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

// A system notification, the way Firefox shows one for a finished download (issue #105).
export function firefoxNotify(win, { title, body }) {
  try {
    const Ci = win.Ci ?? win.Components.interfaces;
    const Cc = win.Cc ?? win.Components.classes;
    const alert = Cc['@mozilla.org/alert-notification;1'].createInstance(Ci.nsIAlertNotification);
    alert.init('vitre-notch', 'chrome://branding/content/icon64.png', title, body);
    Cc['@mozilla.org/alerts-service;1'].getService(Ci.nsIAlertsService).showAlert(alert);
    return true;
  } catch { return false; }
}

export function createFirefoxHost(win) {
  const os = win.Services.appinfo.OS;
  const prefs = new FirefoxPrefs(win.Services);
  const spaces = new FirefoxSpaces(win);
  const tabs = new FirefoxTabs(win, { tiles: new FirefoxTiles(win), spaces });
  const nav = new FirefoxNav(win);
  const isPrivate = win.PrivateBrowsingUtils.isWindowPrivate(win);
  let downloads;
  try {
    downloads = new FirefoxDownloads(win.ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs').Downloads, { win, isPrivate });
  } catch { /* no download list here */ }
  return {
    tabs,
    spaces,
    nav,
    bookmarks: win.PlacesUtils ? new FirefoxBookmarks(win.PlacesUtils, tabs,
      () => win.ChromeUtils.importESModule('resource://gre/modules/PlacesTransactions.sys.mjs').PlacesTransactions) : undefined,
    history: win.PlacesUtils ? new FirefoxHistory(win.PlacesUtils, win.Ci, { isPrivate }) : undefined,
    copy: text => win.Cc['@mozilla.org/widget/clipboardhelper;1'].getService(win.Ci.nsIClipboardHelper).copyString(text),
    // What a private window writes down goes with it.
    documents: folder => (isPrivate ? new MemoryDocuments() : new FirefoxDocuments(win, folder)),
    prefs,
    release: firefoxRelease(win, prefs),
    // The pref and bookmark observers live in services that outlive the window. Left in
    // place they would keep a closed window, and all of Vitre in it, in memory.
    dispose() {
      tabs.dispose();
      spaces.dispose();
      nav.dispose();
      prefs.dispose();
      this.bookmarks?.dispose();
      downloads?.dispose();
    },
    downloads,
    extensions: new FirefoxExtensions(win),
    files: new FirefoxFiles(win),
    cursors: FirefoxCursors.supportedBy(win) ? new FirefoxCursors(win) : undefined,
    now: () => Date.now(),
    platform: os === 'Darwin' ? 'mac' : os === 'WINNT' ? 'win' : 'linux',
    pointer: () => requestPointer(win),
    notify: note => firefoxNotify(win, note),
    window: new FirefoxWindow(win),
  };
}
