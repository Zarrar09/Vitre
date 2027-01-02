// The tabs of a window, on top of gBrowser: the host contract's TabHost (src/core/host.mjs).

import { Emitter } from '../../core/emitter.mjs';
import { brief, HOME_NAME, isHomePage, isTourPage, browserPage } from '../../core/address.mjs';
import { pageOf } from '../../core/comeback.mjs';
import { TAB_EVENTS } from '../../core/host.mjs';
import { movedInNotch } from '../../core/notch-tabs.mjs';
import { LOGO, sharpIcon } from './icons.mjs';
import { cornerOnScreen } from './screen.mjs';
import { pageSays } from './tab-page.mjs';
import { sharingOf, stopSharing } from './sharing.mjs';
import { TabMark, moment } from './tab-mark.mjs';
import { isMissed } from './unsaved.mjs';

// Firefox's tab events, and what each is in the contract.
const FROM_FIREFOX = {
  TabOpen: 'open',
  TabClose: 'close',
  TabSelect: 'activate',
  TabMove: 'move',
  TabPinned: 'update',
  TabUnpinned: 'update',
  TabAttrModified: 'update',
  TabBrowserDiscarded: 'update',
  TabBrowserInserted: 'update',
  // A restored tab gets its saved values, its pin to the notch among them, just before this.
  SSTabRestoring: 'update',
};

const READER = 'about:reader?';
const START_PAGES = 'privilegedabout';     // the process that Firefox has for them
const BEGINS_MS = 1000;     // a load that has not begun by then never does, as with a link for another app
const COMES_BACK_MS = 4000;     // the last tabs take longer

export class FirefoxTabs {
  #win; #gBrowser; #tiles; #spaces; #picks; #containers; #video;
  #notch;                     // the mark of the tabs pinned to the notch (issue #115)
  #ids = new WeakMap();
  #seen = new WeakMap();
  #opening = new WeakSet();   // tabs whose first load has yet to begin
  #byId = new Map();
  #seq = 0;
  #blankName;                 // what Firefox calls a new tab, in its language
  #events = new Emitter(...TAB_EVENTS);
  #listeners = [];

  // tiles: FirefoxTiles, which places the pages of a split window. spaces: FirefoxSpaces.
  // picks: FirefoxPicks, which knows the tabs that are picked together. containers:
  // FirefoxContainers, which knows the one a tab is in. video: VideoWindow, for a page's video.
  constructor(win, { tiles = null, spaces = null, picks = null, containers = null, video = null } = {}) {
    this.#win = win;
    this.#gBrowser = win.gBrowser;
    this.#tiles = tiles;
    this.#spaces = spaces;
    this.#picks = picks;
    this.#containers = containers;
    this.#video = video;
    // Before the events below are passed on, so that they tell of a tab as it is.
    this.#notch = new TabMark(win, 'vitre.notch');
    this.#listeners.push(() => this.#notch.dispose());
    for (const part of [picks, containers]) if (part) this.#listeners.push(part.on('change', () => this.#emit('move', null)));
    // Switching hides and shows many tabs, so the list is read once, after it.
    if (spaces) this.#listeners.push(spaces.on('change', () => this.#emit('activate', this.#gBrowser.selectedTab)));
    // Firefox would animate tabs coming and going in its own strip, which nobody sees here. Until
    // that is over a closed tab still counts, so several came back in the wrong order (issue #220).
    win.gReduceMotionOverride = true;
    this.#listeners.push(() => { win.gReduceMotionOverride = undefined; });
    const container = this.#gBrowser.tabContainer;
    for (const [type, mapped] of Object.entries(FROM_FIREFOX)) {
      const fn = ({ target: tab }) => {
        // Its browser comes before the event that says it has opened.
        if (!this.#ids.has(tab)) this.#opens(tab); else if (tab.hasAttribute('busy')) this.#opening.delete(tab);
        this.#emit(mapped, tab);
      };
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
        if (!tab) return;
        if (browser.currentURI?.spec !== 'about:blank') this.#opening.delete(tab);
        this.#emit('update', tab);
      },
    };
    this.#gBrowser.addTabsProgressListener(progress);
    this.#listeners.push(() => this.#gBrowser.removeTabsProgressListener(progress));
    if (win.gBrowserInit) this.#awaitFirst(this.#gBrowser.selectedTab, win.gBrowserInit.uriToLoadPromise);
  }

  get tiles() { return this.#tiles; }

  // For the parts of this host that open tabs in other ways.
  idOf(tab) { return this.#id(tab); }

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

  // A tab that was not loaded since the browser started has its page's address in the saved
  // session only: Firefox itself calls it about:blank until then. A page that is read in the
  // reader is still that page (issue #235).
  #urlOf(tab) {
    let url = tab.linkedBrowser?.currentURI?.spec ?? '';
    if (url === 'about:blank' && tab.hasAttribute('pending')) url = this.#win.SessionStore?.getLazyTabValue(tab, 'url') || url;
    return url.startsWith(READER) ? this.#win.ReaderMode.getOriginalUrl(url) ?? url : url;
  }

  // Whether it is at home with the name Firefox gives every new tab.
  #isBlank(tab, url) {
    return isHomePage(url) && tab.label === (this.#blankName ??= this.#gBrowser.tabContainer.emptyTabTitle);
  }

  // Firefox forgets the name of a page that crashed (issue #333); the saved session has it.
  #nameOf(tab) {
    if (!tab.hasAttribute('crashed')) return tab.label;
    return pageOf(JSON.parse(this.#win.SessionStore.getTabState(tab))).title;
  }

  #info(tab) {
    const browser = tab.linkedBrowser;
    const url = this.#urlOf(tab);
    const own = browserPage(url);
    const written = url === 'about:blank' && pageSays(tab, page => page.contentPrincipal?.isContentPrincipal);
    return {
      id: this.#id(tab),
      url,
      title: own?.title ?? (!written && this.#isBlank(tab, url) ? HOME_NAME : brief(this.#nameOf(tab))),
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
      sharing: sharingOf(tab),
      lastAccessed: tab.selected ? Date.now() : this.#lastAccessed(tab),
      notch: this.#notch.since(tab),
      split: tab.splitview?.splitViewId || 0,
      space: this.#spaces?.spaceOf(tab) ?? '',
      written,
      away: !!this.#spaces?.isAway(tab),
      container: this.#containers?.of(tab) ?? null,
      picked: !!this.#picks?.has(tab) && !tab.hidden,
      beside: !tab.selected && !!tab.splitview && tab.splitview === this.#gBrowser.selectedTab?.splitview,
    };
  }

  // The first tab of a window is there before the page the window opens with, and before the last tabs
  // come back into it. It would pass for home, whose address bar then shows for a moment (issue #441).
  // opens: an address, or null where tabs come back, or a promise of that while Firefox makes up its mind.
  async #awaitFirst(tab, opens) {
    if (tab.linkedBrowser.currentURI?.spec !== 'about:blank' || (opens && isHomePage(opens))) return;
    this.#opening.add(tab);
    const url = await opens;
    if (url && isHomePage(url)) this.#hasBegun(tab); else setTimeout(() => this.#hasBegun(tab), COMES_BACK_MS);
  }

  #hasBegun(tab) {
    if (this.#opening.delete(tab) && !tab.closing && tab.isConnected) this.#emit('update', tab);
  }

  // Firefox tells of a new tab just before it starts loading its page (issue #144), so a tab
  // counts as loading until the code that opened it is done and the tab can be asked.
  #opens(tab) {
    const begun = () => this.#hasBegun(tab);
    this.#opening.add(tab);
    // What opened it starts the load right after that, or is a page, which does so in its own time.
    // Firefox says so a few frames later, and for those the tab would pass for a start page.
    queueMicrotask(() => {
      const { userTypedValue, remoteType } = tab.linkedBrowser ?? {};
      const isFromPage = tab.openerTab && remoteType !== START_PAGES;
      if (userTypedValue || isFromPage) setTimeout(begun, BEGINS_MS); else begun();
    });
  }

  // Whether a tab behind the others has yet to get its first page. Until that arrives its
  // address is only in the address bar, and unloading the tab would lose it.
  #awaitsPage(tab) {
    const browser = tab.linkedBrowser;
    return !tab.selected && !!browser?.userTypedValue && browser.currentURI?.spec === 'about:blank';
  }

  // Pins a tab to the notch, or takes it off.
  setNotch(id, on) {
    const tab = this.#tab(id);
    if (!tab || (this.#notch.since(tab) > 0) === on) return;
    if (on) this.#notch.put(tab); else this.#notch.drop(tab);
    this.#emit('update', tab);
  }

  // Puts it right before another tab there, or with null after the last.
  placeInNotch(id, before) {
    const moved = movedInNotch(this.list(), id, before, moment()).map(([other, since]) => [this.#tab(other), since]);
    for (const [tab, since] of moved) this.#notch.date(tab, since);
    for (const [tab] of moved) this.#emit('update', tab);
  }

  moveToSpace(id, space) { const tab = this.#tab(id); if (tab) this.#spaces?.take(tab, space); }

  // Several pages at once (issue #49, tiles.mjs). Puts a tab, or a new one, beside another, and
  // gives the id of the one that went there.
  split(id, otherId = null) {
    const tab = this.#tab(id);
    const other = otherId ? this.#tab(otherId) : this.#gBrowser.addTrustedTab('about:newtab', { inBackground: true });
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

  // A tab opened in the background and never selected reports lastAccessed 0, which would
  // make it look idle since 1970 and get it unloaded at once. Count from when Vitre first
  // saw the tab instead.
  #lastAccessed(tab) {
    return Math.max(tab.lastAccessed || 0, this.#seen.get(tab) ?? 0);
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

  open({ url = 'about:newtab', background = false, index, pinned = false, container } = {}) {
    // Firefox leaves its address bar empty for these.
    if (isTourPage(url) && !this.#win.gInitialPages.includes(url)) this.#win.gInitialPages.push(url);
    // Firefox calls the position tabIndex; an index option would be ignored.
    const tab = this.#gBrowser.addTrustedTab(url, { tabIndex: index, inBackground: background, pinned, userContextId: container && Number(container) });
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

  // forget: it is not among the closed tabs afterwards.
  close(id, { forget = false } = {}) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.removeTab(tab, { animate: false, skipSessionStore: forget });
  }

  pick(id, on) { const tab = this.#tab(id); if (tab) this.#picks?.pick(tab, on); }

  pickTo(id, options) { const tab = this.#tab(id); if (tab) this.#picks?.pickTo(tab, options); }

  pickNone() { this.#picks?.none(); }

  closePicked() { this.#picks?.close(); }

  // Every other tab of the space on screen but the pinned ones and, from one that is picked, those
  // picked with it. Firefox asks first when they are many.
  closeOthers(id) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.removeAllTabsBut(tab);
  }

  // A tab that is not loaded gets loaded, in the background.
  reload(id) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.reloadTab(tab);
  }

  setMuted(id, on) {
    const tab = this.#tab(id);
    if (tab && !!tab.muted !== on) tab.toggleMuteAudio();
  }

  stopSharing(id) {
    const tab = this.#tab(id);
    if (tab) stopSharing(tab);
  }

  // Next to the tab itself, with its history, in the background as Firefox does it.
  duplicate(id) {
    const tab = this.#tab(id);
    if (!tab) return null;
    const copy = this.#gBrowser.duplicateTab(tab);
    if (!tab.pinned) this.#gBrowser.moveTabAfter(copy, tab.splitview ?? tab);
    return this.#id(copy);
  }

  // Next to the tab, and in front if that was.
  openIn(id, container) {
    const tab = this.#tab(id);
    if (!tab) return null;
    const copy = this.open({ url: this.#urlOf(tab), background: true, container });
    if (!tab.pinned) this.#gBrowser.moveTabAfter(this.#tab(copy), tab.splitview ?? tab);
    if (tab.selected) this.activate(copy);
    return copy;
  }

  // A tab in a split takes the whole of it along.
  moveToWindow(id, at) {
    const tab = this.#tab(id);
    if (!tab) return;
    const corner = at && cornerOnScreen(tab.ownerDocument.defaultView, at);
    const options = corner ? { screenX: corner.x, screenY: corner.y } : {};
    if (this.#picks?.has(tab)) this.#picks.toWindow(tab, options); else this.#gBrowser.replaceTabWithWindow(tab, options);
  }

  activate(id) {
    const tab = this.#tab(id);
    if (tab) this.#gBrowser.selectedTab = tab;
  }

  // Play, pause, previous or next for the tab's media, through the controller the media
  // keys use (issue #105).
  mediaAction(id, action) {
    const tab = this.#tab(id);
    const controller = tab?.linkedBrowser?.browsingContext?.mediaController;
    // Sound the media keys cannot reach, such as a game's Web Audio, is muted instead of
    // paused, and playing again unmutes it (issue #115).
    if (tab && action === 'play' && tab.muted) tab.toggleMuteAudio?.();
    if (tab && action === 'pause' && !controller?.isActive) {
      if (!tab.muted) tab.toggleMuteAudio?.();
      return;
    }
    if (!controller) return;
    const run = { play: () => controller.play(), pause: () => controller.pause(), previous: () => controller.prevTrack(), next: () => controller.nextTrack() }[action];
    try { run?.(); } catch { /* the page stopped controlling its media */ }
  }

  // What the page says is playing (its Media Session), or null. The artwork is left out:
  // drawing a page's remote image in the browser's own interface would load it from there.
  // playing is the controller's own state, which changes the moment the media pauses, where
  // Firefox keeps the tab's sound mark for a few seconds more; null when nothing is controlled.
  mediaInfo(id) {
    try {
      const controller = this.#tab(id)?.linkedBrowser?.browsingContext?.mediaController;
      if (!controller) return null;
      const playing = controller.isActive ? controller.isPlaying : null;
      let m = null;
      try { m = controller.getMetadata(); } catch { /* no metadata while nothing is controlled */ }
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
    const controller = this.#tab(id)?.linkedBrowser?.browsingContext?.mediaController;
    if (typeof controller?.setVolume !== 'function') return false;
    try { controller.setVolume(Math.min(1, Math.max(0, volume))); return true; } catch { return false; }
  }

  videoPlace(id) { return this.#video?.placeOf(this.#tab(id)?.linkedBrowser) ?? null; }
  moveVideo(id) { this.#video?.move(this.#tab(id)?.linkedBrowser); }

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

  // Firefox refuses some tabs, such as about: pages, and one that has yet to get its page is
  // refused here. The tab's state is saved first: Firefox collects it with some delay, and a
  // tab unloaded before that comes back blank. Report what happened.
  async discard(id, { careful = false } = {}) {
    const unloaded = tab => tab.hasAttribute('pending') || tab.hasAttribute('discarded');
    const watched = tab => this.#video?.placeOf(tab.linkedBrowser) === 'window';
    const free = () => { const tab = this.#tab(id); return tab && !tab.selected && !unloaded(tab) && !this.#awaitsPage(tab) && !watched(tab) ? tab : null; };
    const tab = free();
    if (!tab) return false;
    const { linkedBrowser: page, lastAccessed } = tab;
    // A page that is gone before it has answered is not free any more either.
    if (careful && await isMissed(this.#win, page).catch(() => true)) return false;
    await this.#gBrowser.prepareDiscardBrowser(tab);
    // It may have been opened, closed or used meanwhile.
    if (free() !== tab || tab.lastAccessed !== lastAccessed) return false;
    this.#gBrowser.discardBrowser(tab);
    return unloaded(tab);
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { for (const off of this.#listeners) off(); this.#tiles?.dispose(); this.#picks?.dispose(); }
}
