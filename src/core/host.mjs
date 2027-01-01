// The host contract. The Vitre UI talks only to a host, never to Firefox globals.
// Two implementations exist: MockHost (harness and tests) and the Firefox host in src/hosts/firefox.
//
// A host has:
//   tabs: TabHost
//   prefs: PrefStore
//   now(): number            milliseconds, replaceable in tests
//   platform: 'mac' | 'win' | 'linux'
//   notify({ title, body, inNotch })         optional: a system notification. What the notch shows
//                                               by itself (inNotch) only sounds while one is in sight
//   pointer(): Promise<{ x, y, time } | null>    optional: last pointer position in the
//                                               root's client coordinates and when it was seen
//   files: { save(name, text), open() }          optional: native save and open dialogs;
//                                               open() resolves to the file text or null
//     pickPicture(), pictureUrl(name)          optional: asks for a photo for the profile button,
//                                               keeps a small square copy and resolves to its
//                                               name, or null; the address of one it kept
//     openIcons(), openSvg()                   optional: asks for SVG files or an icon pack, as
//                                               [{ name, text }]; for one SVG, its text or null
//     pickSiteIcon()                           optional: { svg: text }, { photo: a small WebP as a
//                                               data: address } or null
//   logo                                       optional: the address of Vitre's logo
//   symbols: Map(address -> SVG text)          optional: icons that have a one-tone drawing of
//                                               their own, so that none is made from their pixels
//   release: { version, file, latest(), update } optional: this build's version and the latest
//                                               release on GitHub (see src/core/updates.mjs).
//                                               update, where Vitre can replace itself, gets and
//                                               starts the new one (see src/core/update-run.mjs)
//   bookmarks: BookmarkHost                      optional: the browser's bookmarks
//   droppedLinks: { accepts(event), open(event) }   optional: whether a drag has links or files to
//                                               open; opens them and resolves to the tabs' ids
//   spaces: SpaceHost                            optional: separate sets of tabs in the window
//   containers: ContainerHost                    optional: tabs with cookies of their own
//   history: HistoryHost                         optional: the pages that were visited
//   closedTabs: ClosedTabHost                    optional: the tabs and windows closed lately
//   copy(text)                                  optional: puts text on the clipboard
//   memory: number                              optional: the computer's, in gigabytes
//   isPrivate: boolean                          optional: the window keeps nothing of what is done
//   documents(folder, { ofSettings }): DocumentHost   optional: small files of Vitre's own, kept
//                                               between sessions. Those of a private window go
//                                               with it, but not those that are settings
//   cursors: CursorHost                         optional: the system's cursors, for Vitre only
//   window: WindowHost                          optional: the browser window
//   nav: NavHost                                 optional: back, forward, reload and home for the
//                                               active tab
//   zoom: ZoomHost                              optional: how far the active tab's page is zoomed
//   startup: StartupHost                        optional: how the browser starts
//   missingSandbox: { guide }                   optional: the system switches off part of the browser's
//                                               protection, and the page that says how to get it back
//   profiles: ProfileHost                       optional: the browser once more for somebody else
//   processes: ProcessHost                      optional: what the browser runs in
//
// ProcessHost
//   list(): Promise<{ id, mb, isSeen, isBusy }[]>    what each holds, whether something in it is on the
//                                           screen, and whether it plays, shares or loads. Empty in
//                                           a window that leaves it to another one
//   tidy(id): Promise<boolean>              has it give back what it only keeps in case, and whether
//                                           it did. Pages stay as they are
//   onAway(ms, fn): unsubscribe             fn(isAway) when nobody touched the computer for that
//                                           long, and when somebody does again
//
// CursorHost
//   current                                 the name of the set in use, or null
//   use(name, draw): Promise                keeps a set and puts it in use; draw() gives a Map of a
//                                           CSS cursor's name to the bytes of its .cur file, and is
//                                           not asked where another window does it for this one
//   resize(px)                              the side of a cursor, in CSS pixels
//   clear(): Promise                        back to the system's own
//
// DocumentHost
//   read(name): Promise<value | null>       null when there is none
//   write(name, value): Promise             value: anything JSON can hold. Asked for by the time
//                                           it returns, so a window that goes can still write
//   remove(name): Promise, names(): Promise<string[]>
//   shared: boolean                         whether the other windows have the same ones
//
// WindowHost
//   backdrops, setBackdrop(kind)            what shows around the page when the sidebar is open:
//                                           'clear' (see-through), 'frosted' (the system blurs
//                                           what is behind) or 'solid'. setBackdrop returns the
//                                           kind in use.
//   still(): Promise<ImageBitmap>           optional: a picture of the window as it is now
//   minimize(), toggleMaximize(), close()   optional: the window buttons
//   maximized: boolean                      full screen counts as maximized; restoring leaves it
//   fillScreen(): Promise                   optional: takes the window full screen as soon as it is
//                                           up, unless it is a site's popup
//   pageFills: boolean                      whether a page has the screen to itself, such as a video
//   focusPage()                             optional: hands the keys to the page
//   single: boolean                         a window for one page, without tabs, such as a popup
//   on('change', fn): unsubscribe           after any of these changes
//
// NavHost
//   back(e), forward(e), reload(e), home(e)  e: the click it was asked for with, if any. With Ctrl
//                                           or the middle button it opens in a new tab
//   pages(): [{ step, title, url, icon }]   the active tab's, newest first. step: how far on from
//                                           the one it is on, which is 0
//   go(step, e)                             to one of them
//   state(): { canGoBack, canGoForward }    for the active tab
//   on('change', fn): unsubscribe           when state() may have changed
//
// ZoomHost
//   state(): { percent, zoomed }            zoomed: whether that is not the usual size
//   reset()                                 back to the usual size
//   on('change', fn): unsubscribe           fn({ byHand }): the person zoomed, and it did not just
//                                           come with the page or the tab
//
// TabHost
//   list(): TabInfo[]                       in display order, pinned first
//   open({ url, background, index, pinned, container }): id   container: the id of one
//   openIn(id, container): id | null        optional: the tab's page once more, next to it, in a
//                                           container, or with null in none
//   close(id, { forget })                forget: not among the closed tabs afterwards
//   closeOthers(id)                         optional: every other tab on the list that is not pinned,
//                                           nor picked with it
//   reload(id), duplicate(id): id | null    optional; a copy goes next to it, in the background
//   setMuted(id, on)                        optional
//   stopSharing(id)                         optional: ends its use of the camera, the microphone and
//                                           the screen, and it has to ask before it goes on
//   moveToWindow(id, at)                    optional: to a window of its own, with all of its split
//                                           and those picked with it; at: { x, y } on the screen,
//                                           where it was let go
//   pick(id, on)                            optional, with the three after it: picks a tab along
//                                           with the one in front, or takes it out again
//   pickTo(id, { add })                     every tab from the last one picked to this one, and
//                                           with add those picked before too
//   pickNone(), closePicked()               going to a tab gives up what is picked as well
//   activate(id)
//   move(id, index)
//   pin(id, pinned)
//   load(id, url): id | null                opens an address in a tab that is already there
//   discard(id, { careful }): Promise<boolean>   save the tab and unload it, keep its entry; false if
//                                           refused, as by a page that holds something unsaved. careful:
//                                           nobody asked for it, so also not where something was typed,
//                                           nor where the site may show messages
//   preview(id, canvas): Promise<boolean>   optional: draws the tab's page into canvas; false
//                                           when there is nothing to draw, as for an unloaded tab
//   on(type, fn): unsubscribe               types: 'open' 'close' 'update' 'move' 'activate'
//   mediaAction(id, 'play' | 'pause' | 'previous' | 'next')   optional
//   mediaInfo(id): { title, artist, playing } | null  optional: what the page says is
//                                           playing, and whether it is (null when unknown)
//   canSetVolume, setVolume(id, 0..1)      optional: the volume of what the tab plays
//   videoPlace(id): 'page' | 'window' | null   optional: where the video it plays is, in its page or
//                                           in a small window of its own; null for none
//   moveVideo(id)                           optional: from the one to the other
//   split(id, otherId | null)              optional: shows another tab, or a new one, in a tile
//                                           beside id; up to four (issue #49)
//   leaveSplit(id), endSplit(id)            takes one tab out of its split, or all of them
//   moveTile(id, 'left' | 'right' | 'up' | 'down')
//   moveToSpace(id, space)                  optional: moves a tab to another space
//   splitOf(id): { ids, layout, most }      the tabs on screen with it, itself included, their
//                                           layout (src/core/tiles.mjs), and how many fit
//   setNotch(id, on)                        optional: pins the tab to the notch or takes it
//                                           off; kept through a restart (issue #115)
//   placeInNotch(id, before)                puts it, pinned or not, right before another tab
//                                           there, or with null after the last (issue #316)
//
// DownloadHost (optional, host.downloads)
//   on('start', fn): unsubscribe            fn({ name }): one began in this window
//   on('change', fn): unsubscribe           fn({ active, progress, done }): downloads running,
//                                           how far along they are together (0 to 1, or null
//                                           when unknown), and done once when the last one
//                                           finishes well
//   on('list', fn): unsubscribe             something in the list changed: one came, went, stopped
//                                           or goes on
//   on('move', fn): unsubscribe             those running got further, a few times a second
//   underWay(): DownloadInfo[]              those running or paused, the one that began last first
//   recent(limit, { check, query, kind }): Promise<DownloadInfo[]>   the latest files, newest
//                                           first, those of earlier sessions too; check looks
//                                           whether each file is still there; query: words to look
//                                           for; kind: one of FILE_KINDS (src/core/downloads.mjs)
//   open(id)  show(id)                      show selects the file in its folder
//   pause(id)  retry(id)  cancel(id)        retry also goes on with one that is paused
//   openWhenDone(id, on)                    opens it by itself once it is done
//   keepAfterAll(id): Promise               asks about one that was held back, and does as told
//   remove(id), clear(): Promise            take one off the list, or all that are over; the
//                                           files stay
//   deleteFile(id): Promise                 the file itself, and what the list and history know
//   hasPicture(name)                        whether a file of that name could show itself
//   picture(id): Promise<Element | null>    a small square picture of it, for the caller to keep
//   drag(id, dataTransfer): boolean         puts the file into a drag that has begun
//   folder(): Promise                       { name, path, free, asks }: where files are saved, the
//                                           bytes free there or null, and whether each one is
//                                           asked about
//   openFolder()  chooseFolder(): Promise  askEachTime(on)
//
// DownloadInfo
//   { id, name, url, page, time, size, loaded, total, state }   page: where it came from, or ''
//   state: 'running' 'paused' 'done' 'missing' 'failed' 'cancelled' 'blocked'
//   speed, movedAt, trail                   bytes a second, when it last got further, and how
//                                           fast it was along the way (src/core/speed-trail.mjs)
//   why                                     why it failed: 'source', 'target' or ''
//   opens  canPause  canRetry  canKeep      whether it opens when done, and what can be done
//
// ScreenshotHost (optional, host.screenshots; issue #303)
//   onKept(fn)                              fn({ way: 'copy' | 'save', picture, box }) after a
//                                           picture of a page was copied or saved: a small copy of
//                                           it as an element, and where it is in the window. It
//                                           returns true when it says itself that it was copied,
//                                           which the browser then does not
//   saving: boolean                         one is on its way to the disk, a download as any other
//
// HistoryHost (optional, host.history)
//   kept: boolean                           false in a private window, which keeps none
//   search(query, limit)                    pages matching a query, best first, as
//                                           [{ url, title, icon }]
//   visits({ query, before, limit }): Promise<{ items, next }>   optional, for the library
//                                           (issue #158): visits as [{ url, title, icon, time }],
//                                           newest first; with a query, the pages that match at
//                                           their last visit. next goes into before for the part
//                                           after it, and is null at the end
//   remove(url), removeSite(host), removeBetween(from, to): Promise   for good
//
// AlertHost (optional, host.alerts; issue #332)
//   list: [{ id, title, text, source, picture, isSite, dir, lang, actions }]   what sites have to say in
//                                           this window, the newest first. source: who says it.
//                                           actions: [{ action, title }], the site's own buttons
//   on('change', fn): unsubscribe
//   hold(on)                                none goes by itself while somebody points at them
//   open(id, action), close(id)
//   settings(id), block(id)                 the site's settings, and never again
//   quiet(ms), quietUntil                   nothing from anybody for a while, and until when that is, or 0
//
// ClosedTabHost (optional, host.closedTabs)
//   on('change', fn): unsubscribe           one was closed, came back or was forgotten
//   recent(): [{ id, time, icon, pages }]   newest first; pages: [{ url, title }], one for a tab, and
//                                           for a window all it had, the one in front first
//   reopen(id)                              brings it back where it was, with the pages behind it
//   forget(id), forgetAll()
//
// ExtensionHost (optional, host.extensions)
//   list(): [{ id, name, icon, badge, enabled, hasOptions, hasPanel }]   those allowed in this window, as
//                                           they are for the tab in front
//   run(id, anchor): 'popup' | 'ran' | ''   what the extension's own button does; a popup hangs
//                                           from anchor
//   options(id)
//   togglePanel(id)                         its panel beside the page. run() does this too for one
//                                           that has no button
//
// ExtensionAskHost (optional, host.extensionAsks; issue #279)
//   list: [{ id, kind, name, icon, count }]   what waits for a yes. kind: 'update' for one that asks for a
//                                           new permission, 'added' for one from another program, or
//                                           'imported' for all of those brought from another browser,
//                                           which has a count in place of a name and an icon
//   on('change', fn): unsubscribe           fn({ fresh }) with those that are new, to be said once
//   answer(id)                              shows what is asked for, or adds those that were brought
//   refuse(id)                              leaves out those that were brought
//
// SpaceHost (optional, host.spaces; issue #164)
//   list: [{ id, name }], current: id
//   switchTo(id), add(name): id | null, rename(id, name), remove(id)
//   on('change', fn): unsubscribe           after any of it changed
//
// ContainerHost (optional, host.containers; issue #221)
//   list: [{ id, name, colour }]
//   asked: whether New tab asks for the container first
//   on('change', fn): unsubscribe           after one was made, changed or removed
//   manage()                                shows where they are made, named and removed
//
// StartupHost (optional, host.startup; issue #205)
//   first: boolean                          this is the first start of a new profile
//   reopens: boolean, setReopens(on)        whether it starts with the tabs of last time
//   canBeDefault: boolean                   whether the system can make it the default browser
//   isDefault(), makeDefault(): Promise<boolean>   the second asks the system for it, which may
//                                           leave it to the user; both say whether it is
//   lastStep?: string                       what the user then has to do there, in a few words
//   settle?(): Promise                      takes its place among the apps of the system, where nothing
//                                           that installs it does that
//
// ProfileHost (optional, host.profiles; issue #285)
//   read(): Promise<ProfileInfo[]>          all of them, by name. There is always the one in use
//   on('change', fn): unsubscribe           one was made, changed or removed, here or in another
//                                           window of the browser
//   open(id): Promise                       its window comes to the front, or a new one opens
//   create({ name, look, like, photo, badge }): Promise<id>   like: the id of the one whose settings
//                                           it starts with, or null for none
//   update(id, { name, look, photo, badge }): Promise   what is left out stays. photo: a small picture
//                                           for it to keep, a Blob. badge: one for the taskbar
//   remove(id): Promise                     with all that is in it. Fails with a reason to show while
//                                           its window is open. The one in use closes
//   openOthers(): Promise<string[]>         the names of the others that are open right now
//   asks: boolean, setAsks(on): Promise     whether the browser asks at every start which one to open
//   shared: boolean                         whether there has ever been more than one
//
// ProfileInfo
//   { id, name, look, known, current, last, photo }   last: whether it is the one used last. look: { light, pet, picture } (src/core/profiles.mjs).
//                                           known: whether anybody chose it. photo: the address of its
//                                           picture where that is a photo
//
// TabInfo
//   { id, url, title, icon, pinned, active, discarded, loading, audible, muted, sharing, lastAccessed, notch, split, beside, space, written, away, picked, container }
//   container is the { id, name, colour } the tab is in, or null.
//   picked is true while several tabs are picked and this is one of them; the one in front always is.
//   space is the id of the tab's space, '' for a pinned one, which is in all of them; away is
//   true while that space is not on screen.
//   split is the number of the split the tab is in, or 0; beside is true while the tab is on
//   screen next to the active one.
//   loading is true while the tab's page is still loading.
//   written is true for a blank page that belongs to the page that opened it, which puts its own
//   content there: a receipt to print. It is no start page, though its address is one.
//   notch is when the tab was pinned to the notch, 0 when it is not.
//   sharing names what its page uses now, of camera, microphone and screen, with a space between;
//   'paused' while a call has them all switched off, and '' for a page that uses none.
//
// BookmarkHost
//   roots: { toolbar, menu, other }         folder ids of the built in roots
//   children(folderId): Promise<BookmarkNode[]>   one level, in order; [] when empty or gone
//   get(id): Promise<BookmarkNode | null>
//   preview(folderId, limit): Promise<BookmarkNode[]>   the first few bookmarks in a folder
//   insert({ parentId, url, title, index }): Promise<id>   index omitted means the end
//   createFolder({ parentId, title, index }): Promise<id>
//   move(id, { parentId, index }): Promise   index counts the folder's other items only
//   remove(id): Promise<() => Promise>      a folder goes with what is in it; call the result to undo
//   removePage(url): Promise<(() => Promise) | null>   every bookmark of a page, with the same
//                                           undo, or null when it has none
//   rename(id, title): Promise
//   open(id, { background, index, pinned, tab }): Promise<tab id | null>   opens a bookmark in a
//                                           new tab, or in the tab with the id given as tab
//   search(query, limit): Promise<BookmarkNode[]>   bookmarks whose title or URL match, best first
//   on('change', fn): unsubscribe           fn({ folders, removed, added }): ids of folders whose
//                                           children changed, ids of removed items, and the new
//                                           bookmarks as { id, parentId, url }
//
// BookmarkNode
//   { id, parentId, index, type: 'bookmark' | 'folder' | 'separator', title, url, icon, childCount }
//   icon is a URL the browser already has cached (page-icon: in Firefox), or ''.
//
// PrefStore
//   get(key, fallback)
//   set(key, value)
//   on(key, fn): unsubscribe                called with the new value

import { Emitter } from './emitter.mjs';
import { movedInNotch } from './notch-tabs.mjs';

export const TAB_EVENTS = ['open', 'close', 'update', 'move', 'activate'];

export function detectPlatform(ua = globalThis.navigator?.userAgent ?? '') {
  if (/Mac|iPhone|iPad/.test(ua)) return 'mac';
  if (/Win/.test(ua)) return 'win';
  return 'linux';
}

// In memory PrefStore. Pass a storage object (such as localStorage) to persist.
export class MemoryPrefs {
  #values = new Map();
  #events = new Emitter();
  #storage;

  constructor(storage = null, prefix = 'vitre.') {
    this.#storage = storage;
    this.prefix = prefix;
    if (storage) {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) {
          try { this.#values.set(key.slice(prefix.length), JSON.parse(storage.getItem(key))); } catch { /* ignore bad entry */ }
        }
      }
    }
  }

  get(key, fallback) {
    return this.#values.has(key) ? this.#values.get(key) : fallback;
  }

  set(key, value) {
    if (Object.is(this.#values.get(key), value)) return;
    if (value === undefined) {
      this.#values.delete(key);
      this.#storage?.removeItem(this.prefix + key);
    } else {
      this.#values.set(key, value);
      this.#storage?.setItem(this.prefix + key, JSON.stringify(value));
    }
    this.#events.emit(key, value);
  }

  keys() { return [...this.#values.keys()]; }

  on(key, fn) { return this.#events.on(key, fn); }
}

let nextId = 1;

// In memory TabHost used by the harness and the tests.
export class MockTabs {
  #tabs = [];
  #events = new Emitter(...TAB_EVENTS);
  #now;

  constructor({ now = () => Date.now() } = {}) {
    this.#now = now;
  }

  list() { return this.#tabs.map(t => ({ ...t })); }

  get(id) {
    const tab = this.#tabs.find(x => x.id === id);
    return tab ? { ...tab } : null;
  }

  open({ url = 'about:blank', title, icon = '', background = false, index, pinned = false } = {}) {
    const tab = {
      id: `t${nextId++}`, url, title: title ?? url, icon, pinned,
      active: false, discarded: false, loading: false, audible: false, muted: false, sharing: '',
      lastAccessed: this.#now(), notch: 0,
    };
    const firstNormal = this.#tabs.findIndex(t => !t.pinned);
    let at = index ?? this.#tabs.length;
    if (pinned) at = Math.min(at, firstNormal === -1 ? this.#tabs.length : firstNormal);
    else if (firstNormal !== -1) at = Math.max(at, firstNormal);
    else at = this.#tabs.length;
    this.#tabs.splice(at, 0, tab);
    this.#events.emit('open', { ...tab, index: at });
    if (!background || this.#tabs.length === 1) this.activate(tab.id);
    return tab.id;
  }

  load(id, url) {
    if (!this.get(id)) return null;
    this.patch(id, { url, title: url, icon: '' });
    return id;
  }

  close(id) {
    const index = this.#tabs.findIndex(t => t.id === id);
    if (index === -1) return;
    const [tab] = this.#tabs.splice(index, 1);
    this.#events.emit('close', { id });
    if (tab.active && this.#tabs.length) {
      const next = [...this.#tabs].sort((a, b) => b.lastAccessed - a.lastAccessed)[0];
      this.activate(next.id);
    }
  }

  closeOthers(id) {
    const { picked } = this.get(id) ?? {};
    for (const t of [...this.#tabs]) if (t.id !== id && !t.pinned && !(picked && t.picked)) this.close(t.id);
  }

  #lastPicked = null;
  #setPicked(ids) {
    const picked = ids.size > 1 ? ids : new Set();
    for (const t of this.#tabs) if (!!t.picked !== picked.has(t.id)) this.patch(t.id, { picked: picked.has(t.id) });
  }

  pick(id, on) {
    const front = this.#tabs.find(t => t.active)?.id, ids = new Set(this.#tabs.filter(t => t.picked).map(t => t.id));
    if (on) { ids.add(front).add(id); this.#lastPicked = id; } else ids.delete(id);
    if (!ids.has(front) && ids.size) this.activate([...ids].at(-1));
    this.#setPicked(ids);
  }

  pickTo(id, { add = false } = {}) {
    const order = this.#tabs.map(t => t.id);
    const from = this.get(this.#lastPicked)?.picked ? this.#lastPicked : this.#tabs.find(t => t.active)?.id;
    const [a, b] = [order.indexOf(from), order.indexOf(id)].sort((x, y) => x - y);
    this.#setPicked(new Set([...(add ? this.#tabs.filter(t => t.picked).map(t => t.id) : []), ...order.slice(a, b + 1)]));
  }

  pickNone() { this.#lastPicked = null; this.#setPicked(new Set()); }
  closePicked() { for (const t of this.#tabs.filter(x => x.picked)) this.close(t.id); }
  reload() { /* there is no page here to load */ }
  setMuted(id, muted) { this.patch(id, { muted }); }

  duplicate(id) {
    const index = this.#tabs.findIndex(t => t.id === id);
    if (index === -1) return null;
    const { url, title, icon } = this.#tabs[index];
    return this.open({ url, title, icon, background: true, index: index + 1 });
  }

  activate(id) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab || tab.active) return;
    for (const t of this.#tabs) {
      // A tab stops being used when it is deactivated, so idle time counts from then.
      if (t.active) { t.active = false; t.lastAccessed = this.#now(); this.#events.emit('update', { ...t }); }
    }
    tab.active = true;
    tab.discarded = false;
    tab.lastAccessed = this.#now();
    this.#events.emit('activate', { ...tab });
    this.pickNone();
  }

  move(id, index) {
    const i = this.#tabs.findIndex(t => t.id === id);
    if (i === -1) return;
    const [tab] = this.#tabs.splice(i, 1);
    const pinnedCount = this.#tabs.filter(t => t.pinned).length;
    const at = tab.pinned ? Math.min(Math.max(index, 0), pinnedCount) : Math.min(Math.max(index, pinnedCount), this.#tabs.length);
    this.#tabs.splice(at, 0, tab);
    this.#events.emit('move', { id, index: at });
  }

  pin(id, pinned) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab || tab.pinned === pinned) return;
    const pinnedCount = this.#tabs.filter(t => t.pinned).length;
    tab.pinned = pinned;
    this.#events.emit('update', { ...tab });
    this.move(id, pinned ? pinnedCount : pinnedCount - 1);
  }

  async discard(id) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab || tab.active || tab.discarded) return false;
    tab.discarded = true;
    this.#events.emit('update', { ...tab });
    return true;
  }

  stopSharing(id) { this.patch(id, { sharing: '' }); }

  mediaAction(id, action) {
    if (action === 'pause') this.patch(id, { audible: false });
    else if (action === 'play') this.patch(id, { audible: true });
    (this.mediaLog ??= []).push([id, action]);
  }
  mediaInfo(id) { return this.media?.[id] ?? null; }

  get canSetVolume() { return true; }
  setVolume(id, volume) { (this.volumes ??= {})[id] = volume; return true; }

  videoPlace(id) { return this.videos?.[id] ?? null; }
  moveVideo(id) { if (this.videos?.[id]) this.videos[id] = this.videos[id] === 'page' ? 'window' : 'page'; }

  setNotch(id, on) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab || (tab.notch > 0) === on) return;
    this.patch(id, { notch: on ? this.#now() : 0 });
  }

  placeInNotch(id, before) {
    for (const [tab, notch] of movedInNotch(this.#tabs, id, before, this.#now())) this.patch(tab, { notch });
  }

  // Test and harness helper: change fields such as title, audible or sharing.
  patch(id, fields) {
    const tab = this.#tabs.find(t => t.id === id);
    if (!tab) return;
    Object.assign(tab, fields);
    this.#events.emit('update', { ...tab });
  }

  on(type, fn) { return this.#events.on(type, fn); }
}

let nextBookmark = 1;

// In memory BookmarkHost. Holds a tree of plain objects; seed() fills it with sample data.
export class MockBookmarks {
  #items = new Map();
  #events = new Emitter('change');
  #tabs;
  roots = { toolbar: 'toolbar', menu: 'menu', other: 'other' };

  constructor({ tabs = null } = {}) {
    this.#tabs = tabs;
    for (const id of Object.values(this.roots)) this.#items.set(id, { id, parentId: '', type: 'folder', title: id, url: '', icon: '', kids: [] });
  }

  #node(item) {
    const parent = this.#items.get(item.parentId);
    return {
      id: item.id, parentId: item.parentId, index: parent ? parent.kids.indexOf(item.id) : 0,
      type: item.type, title: item.title, url: item.url, icon: item.icon,
      childCount: item.kids ? item.kids.length : 0,
    };
  }

  async children(folderId) {
    const folder = this.#items.get(folderId);
    return folder?.kids ? folder.kids.map(id => this.#node(this.#items.get(id))) : [];
  }

  async get(id) {
    const item = this.#items.get(id);
    return item ? this.#node(item) : null;
  }

  // Synchronous insert used by insert() and seed(). type is 'bookmark', 'folder' or 'separator'.
  add({ parentId, type = 'bookmark', url = '', title = '', icon = '', index } = {}) {
    const parent = this.#items.get(parentId);
    if (!parent?.kids) throw new Error(`No folder ${parentId}`);
    const id = `b${nextBookmark++}`;
    this.#items.set(id, { id, parentId, type, title, url, icon, kids: type === 'folder' ? [] : null });
    const at = index == null || index < 0 ? parent.kids.length : Math.min(index, parent.kids.length);
    parent.kids.splice(at, 0, id);
    this.#events.emit('change', { folders: [parentId], removed: [], added: type === 'bookmark' ? [{ id, parentId, url }] : [] });
    return id;
  }

  async preview(folderId, limit = 3) {
    return (await this.children(folderId)).filter(n => n.type === 'bookmark').slice(0, limit);
  }

  async insert(info) { return this.add({ ...info, type: 'bookmark' }); }

  async createFolder({ parentId, title = '', index }) { return this.add({ parentId, title, index, type: 'folder' }); }

  async move(id, { parentId, index }) {
    const item = this.#items.get(id), to = this.#items.get(parentId);
    if (!item?.parentId || !to?.kids) return;
    for (let p = to; p; p = this.#items.get(p.parentId)) if (p === item) return;   // not into itself
    const from = this.#items.get(item.parentId);
    from.kids.splice(from.kids.indexOf(id), 1);
    to.kids.splice(index ?? to.kids.length, 0, id);
    item.parentId = parentId;
    this.#events.emit('change', { folders: [...new Set([from.id, to.id])], removed: [] });
  }

  async removePage(url) {
    const undo = [];
    for (const it of [...this.#items.values()]) if (it.url === url) undo.unshift(await this.remove(it.id));
    return undo.length ? async () => { for (const back of undo) await back(); } : null;
  }

  async remove(id) {
    const item = this.#items.get(id);
    if (!item || !item.parentId) return async () => {};
    const removed = [];
    const drop = it => { removed.push(it); this.#items.delete(it.id); for (const k of it.kids ?? []) drop(this.#items.get(k)); };
    drop(item);
    const parent = this.#items.get(item.parentId);
    const at = parent.kids.indexOf(id);
    parent.kids.splice(at, 1);
    this.#events.emit('change', { folders: [item.parentId], removed: removed.map(it => it.id) });
    return async () => {
      for (const it of removed) this.#items.set(it.id, it);
      parent.kids.splice(Math.min(at, parent.kids.length), 0, id);
      this.#events.emit('change', { folders: [item.parentId], removed: [] });
    };
  }

  async rename(id, title) {
    const item = this.#items.get(id);
    if (!item) return;
    item.title = title;
    this.#events.emit('change', { folders: [item.parentId], removed: [] });
  }

  async open(id, { background = false, index, pinned = false, tab = null } = {}) {
    const item = this.#items.get(id);
    if (!item?.url || !this.#tabs) return null;
    if (tab) return this.#tabs.load(tab, item.url);
    return this.#tabs.open({ url: item.url, title: item.title, icon: item.icon, background, index, pinned });
  }

  // tree: [{ title, url, icon } | { title, children: [...] } | { separator: true }]
  seed(tree, parentId = this.roots.toolbar) {
    for (const n of tree) {
      if (n.separator) this.add({ parentId, type: 'separator' });
      else if (n.children) this.seed(n.children, this.add({ parentId, type: 'folder', title: n.title }));
      else this.add({ parentId, url: n.url, title: n.title, icon: n.icon ?? '' });
    }
  }

  on(type, fn) { return this.#events.on(type, fn); }

  // Bookmarks whose title or URL holds every word of the query.
  async search(query, limit = 20) {
    const words = wordsOf(query);
    const out = [];
    for (const item of this.#items.values()) {
      if (out.length >= limit) break;
      if (item.type === 'bookmark' && words.length && words.every(w => `${item.title} ${item.url}`.toLowerCase().includes(w))) out.push(this.#node(item));
    }
    return out;
  }
}

const matches = ({ title, url }, words) => words.every(w => `${title} ${url}`.toLowerCase().includes(w));

// In memory history. visit() records a page; search() finds pages like MockBookmarks does,
// the most visited first.
export class MockHistory {
  #pages = new Map();
  #visits = [];            // { page, time }, newest first
  #now;
  kept = true;

  constructor({ now = () => Date.now() } = {}) { this.#now = now; }

  visit({ url, title = '', icon = '', time = this.#now() }) {
    const page = this.#pages.get(url) ?? { url, title, icon, visits: 0 };
    page.title = title || page.title;
    page.icon = icon || page.icon;
    page.visits++;
    this.#pages.set(url, page);
    this.#visits.push({ page, time });
    this.#visits.sort((a, b) => b.time - a.time);
  }

  async visits({ query = '', before = null, limit }) {
    const words = wordsOf(query), last = new Set();
    const found = this.#visits.filter(({ page, time }) => {
      if (words.length && (last.has(page) || !matches(page, words))) return false;
      last.add(page);
      return time < (before ?? Infinity);
    });
    const part = found.slice(0, limit);
    return {
      items: part.map(({ page: { url, title, icon }, time }) => ({ url, title, icon, time })),
      next: found.length > limit ? part.at(-1).time : null,
    };
  }

  async remove(url) { this.#forget(({ page }) => page.url === url); }
  async removeSite(host) { this.#forget(({ page }) => new URL(page.url).hostname === host); }
  async removeBetween(from, to) { this.#forget(({ time }) => time >= from && time < to); }

  #forget(gone) {
    this.#visits = this.#visits.filter(v => !gone(v));
    const left = new Set(this.#visits.map(v => v.page));
    for (const [url, page] of this.#pages) if (!left.has(page)) this.#pages.delete(url);
  }

  async search(query, limit = 20) {
    const words = wordsOf(query);
    if (!words.length) return [];
    return [...this.#pages.values()]
      .filter(p => matches(p, words))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, limit)
      .map(({ url, title, icon }) => ({ url, title, icon }));
  }
}

function wordsOf(query) { return String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean); }

// In memory back and forward for MockTabs: each tab keeps the addresses it has shown.
// go(url) loads an address in the active tab, as following a link would.
export class MockClosedTabs {
  #items = [];
  #events = new Emitter('change');
  #nextId = 1;
  reopened = [];

  // item: { time, pages }, closed after those before it.
  close(item) { this.#items.unshift({ id: this.#nextId++, icon: '', ...item }); this.#events.emit('change'); }

  recent() { return [...this.#items]; }
  reopen(id) { this.reopened.push(id); this.forget(id); }
  forget(id) { this.#items = this.#items.filter(item => item.id !== id); this.#events.emit('change'); }
  forgetAll() { this.#items = []; this.#events.emit('change'); }
  on(type, fn) { return this.#events.on(type, fn); }
}

export class MockNav {
  #tabs; #home;
  #events = new Emitter('change');
  #stacks = new Map();

  constructor(tabs, { home = 'about:home' } = {}) {
    this.#tabs = tabs;
    this.#home = home;
    tabs.on('activate', () => this.#events.emit('change'));
    tabs.on('close', ({ id }) => this.#stacks.delete(id));
  }

  // The tab goes to a page, as when a link was pressed.
  visit(url) {
    const tab = this.#active();
    if (!tab) return;
    const stack = this.#stack(tab);
    stack.urls.splice(stack.at + 1, Infinity, url);
    stack.at++;
    this.#show(tab, stack);
  }

  back() { this.#step(-1); }
  forward() { this.#step(1); }
  reload() { /* there is no page here to load */ }
  home() { this.visit(this.#home); }

  pages() {
    const tab = this.#active();
    if (!tab) return [];
    const { urls, at } = this.#stack(tab);
    return urls.map((url, i) => ({ step: i - at, title: url, url, icon: '' })).reverse();
  }

  go(step) { this.#step(step); }

  state() {
    const tab = this.#active();
    const stack = tab ? this.#stack(tab) : null;
    return { canGoBack: !!stack && stack.at > 0, canGoForward: !!stack && stack.at < stack.urls.length - 1 };
  }

  on(type, fn) { return this.#events.on(type, fn); }

  #active() { return this.#tabs.list().find(t => t.active) ?? null; }

  #stack(tab) {
    let stack = this.#stacks.get(tab.id);
    if (!stack) this.#stacks.set(tab.id, (stack = { urls: [tab.url], at: 0 }));
    return stack;
  }

  #step(by) {
    const tab = this.#active();
    if (!tab) return;
    const stack = this.#stack(tab);
    const at = stack.at + by;
    if (at < 0 || at >= stack.urls.length) return;
    stack.at = at;
    this.#show(tab, stack);
  }

  #show(tab, s) {
    this.#tabs.patch(tab.id, { url: s.urls[s.at] });
    this.#events.emit('change');
  }
}

export class MockStartup {
  reopens = false;
  canBeDefault = true;
  #default = false;

  // first: whether it is the first start. asks: the system leaves the choice to the user.
  constructor({ first = false, asks = false } = {}) { this.first = first; this.asks = asks; }

  setReopens(on) { this.reopens = on; }
  async isDefault() { return this.#default; }
  async makeDefault() { this.#default = !this.asks; return this.#default; }
}

export function createMockHost({ storage = null, now = () => Date.now(), platform = detectPlatform() } = {}) {
  const tabs = new MockTabs({ now });
  return { tabs, nav: new MockNav(tabs), bookmarks: new MockBookmarks({ tabs }), history: new MockHistory({ now }), startup: new MockStartup(), prefs: new MemoryPrefs(storage), now, platform };
}

// In memory documents, for a window that keeps nothing.
export class MemoryDocuments {
  shared = false;
  #kept = new Map();
  async read(name) { const text = this.#kept.get(name); return text === undefined ? null : JSON.parse(text); }
  async write(name, value) { this.#kept.set(name, JSON.stringify(value)); }
  async remove(name) { this.#kept.delete(name); }
  async names() { return [...this.#kept.keys()]; }
}
