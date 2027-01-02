// Exercises the Firefox host against a small fake of gBrowser and Services.prefs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FirefoxTabs } from '../src/hosts/firefox/tabs.mjs';
import { FirefoxPrefs } from '../src/hosts/firefox/prefs.mjs';
import { FirefoxWindow } from '../src/hosts/firefox/window.mjs';
import { FirefoxNav } from '../src/hosts/firefox/nav.mjs';
import { FirefoxZoom } from '../src/hosts/firefox/zoom.mjs';
import { FirefoxFiles } from '../src/hosts/firefox/files.mjs';
import { FirefoxDownloads } from '../src/hosts/firefox/downloads.mjs';
import { firefoxRelease } from '../src/hosts/firefox/release.mjs';
import { sharpIcon } from '../src/hosts/firefox/icons.mjs';
import { RELEASES_API } from '../src/core/updates.mjs';
import { toClient } from '../src/hosts/firefox/pointer.mjs';
import { TabModel } from '../src/core/tabs.mjs';

class FakeTab extends EventTarget {
  constructor(url) {
    super();
    this.attrs = new Map();
    this.label = url; this.image = ''; this.pinned = false; this.selected = false;
    this.closing = false; this.hidden = false; this.isConnected = true; this.soundPlaying = false;
    this.lastAccessed = 1;
    this.linkedBrowser = { currentURI: { spec: url }, hasBeforeUnload: false };
  }
  hasAttribute(n) { return this.attrs.has(n); }
}

function fakeGBrowser() {
  const container = new EventTarget();
  const fire = (type, tab) => { const e = new Event(type); Object.defineProperty(e, 'target', { value: tab }); container.dispatchEvent(e); };
  const g = {
    tabs: [], tabContainer: container, progress: null, saved: new Set(),
    get selectedTab() { return this.tabs.find(t => t.selected); },
    set selectedTab(tab) { for (const t of this.tabs) t.selected = t === tab; fire('TabSelect', tab); },
    addTabsProgressListener(l) { this.progress = l; },
    removeTabsProgressListener() { this.progress = null; },
    getTabForBrowser(b) { return this.tabs.find(t => t.linkedBrowser === b); },
    // Firefox's own option names: anything else is ignored there, so it is ignored here too.
    addTrustedTab(url, { tabIndex } = {}) {
      const tab = new FakeTab(url);
      this.tabs.splice(tabIndex ?? this.tabs.length, 0, tab);
      fire('TabOpen', tab);
      return tab;
    },
    removeTab(tab) { tab.closing = true; fire('TabClose', tab); this.tabs.splice(this.tabs.indexOf(tab), 1); tab.isConnected = false; },
    moveTabTo(tab, { tabIndex }) { this.tabs.splice(this.tabs.indexOf(tab), 1); this.tabs.splice(tabIndex, 0, tab); fire('TabMove', tab); },
    pinTab(tab) { tab.pinned = true; fire('TabPinned', tab); },
    unpinTab(tab) { tab.pinned = false; fire('TabUnpinned', tab); },
    async prepareDiscardBrowser(tab) { this.saved.add(tab); },
    // Like Firefox, refuse the selected tab and about: pages.
    discardBrowser(tab) {
      if (tab.selected || tab.linkedBrowser.currentURI.spec.startsWith('about:')) return false;
      tab.attrs.set('pending', '');
      // Like Firefox, a discarded browser has no browsing context and this getter throws.
      Object.defineProperty(tab.linkedBrowser, 'hasBeforeUnload', { configurable: true, get() { throw new TypeError("can't access property \"currentWindowContext\", bc is null"); } });
      fire('TabBrowserDiscarded', tab); return true;
    },
  };
  return g;
}

test('tabs map onto gBrowser and emit host events', async () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const model = new TabModel(tabs);
  const a = tabs.open({ url: 'https://a.example/' });
  const b = tabs.open({ url: 'https://b.example/', background: true });
  assert.equal(model.size, 2);
  assert.equal(model.active().id, a);
  tabs.activate(b);
  assert.equal(model.active().id, b);
  await tabs.discard(a);
  assert.equal(model.get(a).discarded, true);
  await tabs.discard(b);
  assert.equal(model.get(b).discarded, false, 'selected tab is never discarded');
  tabs.move(b, 0);
  assert.deepEqual(model.list().map(t => t.id), [b, a]);
  tabs.pin(a, true);
  assert.equal(model.get(a).pinned, true);
  const browser = gBrowser.tabs.find(t => t.label === 'https://a.example/').linkedBrowser;
  browser.currentURI = { spec: 'https://a.example/next' };
  gBrowser.progress.onLocationChange(browser, { isTopLevel: true });
  assert.equal(model.get(a).url, 'https://a.example/next');
  tabs.close(a);
  assert.equal(model.size, 1);
  assert.equal(tabs.get(a), null);
  tabs.dispose();
});

test('a tab opens at the asked position', () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const a = tabs.open({ url: 'https://a.example/' });
  const b = tabs.open({ url: 'https://b.example/' });
  const c = tabs.open({ url: 'https://c.example/', index: 0, background: true });
  assert.deepEqual(tabs.list().map(t => t.id), [c, a, b]);
  tabs.dispose();
});

test('discard saves the tab, unloads it, and reports whether Firefox did', async () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const a = tabs.open({ url: 'https://a.example/' });
  const config = tabs.open({ url: 'about:config', background: true });
  const b = tabs.open({ url: 'https://b.example/', background: true });
  assert.equal(await tabs.discard(a), false, 'selected');
  assert.equal(await tabs.discard(config), false, 'refused by Firefox');
  const going = tabs.discard(b);
  assert.equal(tabs.get(b).discarded, false, 'not before it is saved');
  assert.equal(await going, true);
  assert.ok(gBrowser.saved.has(gBrowser.tabs.at(-1)));
  assert.equal(await tabs.discard(b), false, 'already unloaded');
  // Selected while it was being saved: it stays.
  const c = tabs.open({ url: 'https://c.example/', background: true });
  const late = tabs.discard(c);
  tabs.activate(c);
  assert.equal(await late, false);
  assert.equal(tabs.get(c).discarded, false);
  tabs.dispose();
});

test('a busy tab is loading until Firefox clears the attribute', async () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const model = new TabModel(tabs);
  tabs.open({ url: 'https://a.example/' });
  const b = tabs.open({ url: 'https://b.example/', background: true });
  const tab = gBrowser.tabs.at(-1);
  await Promise.resolve();
  const modified = () => { const e = new Event('TabAttrModified'); Object.defineProperty(e, 'target', { value: tab }); gBrowser.tabContainer.dispatchEvent(e); };
  tab.attrs.set('busy', 'true');
  modified();
  assert.equal(model.get(b).loading, true);
  tab.attrs.delete('busy');
  modified();
  assert.equal(model.get(b).loading, false);
  tab.attrs.set('busy', 'true');
  tab.attrs.set('pending', '');
  assert.equal(tabs.get(b).loading, false, 'an unloaded tab is not loading');
  tabs.dispose();
});

// Firefox fires TabOpen while the new tab is still blank, then starts the load, and marks the
// tab busy only once the load has begun (issue #144).
test('a tab opened in the background is loading from the start until its page arrives', async () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const model = new TabModel(tabs);
  tabs.open({ url: 'https://a.example/' });
  const open = () => { const id = tabs.open({ url: 'about:blank', background: true }); return [id, gBrowser.tabs.at(-1).linkedBrowser]; };
  const [page, browser] = open();
  assert.equal(model.get(page).loading, true, 'before the load has started');
  browser.userTypedValue = 'https://b.example/';
  const [blank] = open();
  await Promise.resolve();
  assert.equal(model.get(page).loading, true, 'on its way, though not yet busy');
  assert.equal(await tabs.discard(page), false, 'its address would be lost');
  assert.equal(model.get(blank).loading, false, 'a blank tab waits for nothing');
  browser.currentURI = { spec: 'https://b.example/' };
  browser.userTypedValue = null;
  gBrowser.progress.onLocationChange(browser, { isTopLevel: true });
  assert.equal(model.get(page).loading, false);
  assert.equal(await tabs.discard(page), true);
  tabs.dispose();
});

test('the first tab of a window is home only where the window opens with that', async () => {
  const first = async opens => {
    const gBrowser = fakeGBrowser();
    gBrowser.selectedTab = gBrowser.addTrustedTab('about:blank');
    const tabs = new FirefoxTabs({ gBrowser, gBrowserInit: { uriToLoadPromise: opens } }), model = new TabModel(tabs);
    const atOnce = model.showsHome();
    await new Promise(done => setTimeout(done));
    const then = model.showsHome(), browser = gBrowser.selectedTab.linkedBrowser;
    browser.currentURI = { spec: 'https://a.example/' };
    gBrowser.progress.onLocationChange(browser, { isTopLevel: true });
    assert.equal(model.active().loading, false, 'the page is there');
    tabs.dispose();
    return [atOnce, then];
  };
  assert.deepEqual(await first('about:home'), [true, true]);
  assert.deepEqual(await first(Promise.resolve('about:home')), [false, true], 'Firefox had to make up its mind');
  assert.deepEqual(await first('https://a.example/'), [false, false]);
  assert.deepEqual(await first(null), [false, false], 'the last tabs come back');
  assert.deepEqual(await first(Promise.resolve(null)), [false, false]);
});

test('a background tab never selected is not idle since 1970', () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  tabs.open({ url: 'https://a.example/' });
  const before = Date.now();
  const b = tabs.open({ url: 'https://b.example/', background: true });
  gBrowser.tabs.at(-1).lastAccessed = 0;
  assert.ok(tabs.get(b).lastAccessed >= before);
  tabs.dispose();
});

test('move counts listed tabs only, skipping hidden ones', () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const model = new TabModel(tabs);
  const a = tabs.open({ url: 'a' });
  tabs.open({ url: 'hidden', background: true });
  gBrowser.tabs[1].hidden = true;
  const b = tabs.open({ url: 'b', background: true });
  const c = tabs.open({ url: 'c', background: true });
  assert.deepEqual(model.list().map(t => t.id), [a, b, c]);
  tabs.move(c, 1);
  assert.deepEqual(model.list().map(t => t.id), [a, c, b]);
  tabs.move(a, 2);
  assert.deepEqual(model.list().map(t => t.id), [c, b, a]);
  tabs.move(a, 0);
  assert.deepEqual(model.list().map(t => t.id), [a, c, b]);
  assert.equal(gBrowser.tabs.length, 4, 'the hidden tab is still there');
  tabs.dispose();
});

test('frame navigations do not count as tab updates', () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  const model = new TabModel(tabs);
  tabs.open({ url: 'https://a.example/' });
  let changes = 0;
  model.on('change', () => changes++);
  gBrowser.progress.onLocationChange(gBrowser.tabs[0].linkedBrowser, { isTopLevel: false });
  assert.equal(changes, 0);
  tabs.dispose();
});

test('content pointer positions convert to chrome pixels under page zoom', () => {
  // Page zoomed to 150 percent on a 2x display: content CSS pixels are 3 device pixels.
  const p = toClient({ screenX: 200, screenY: 100, ratio: 3, time: 7 }, { ratio: 2, innerScreenX: 50, innerScreenY: 20 });
  assert.deepEqual(p, { x: 250, y: 130, time: 7 });
});

test('prefs store JSON under vitre.* and notify', () => {
  const store = new Map();
  let observer = null;
  const Services = { prefs: {
    PREF_STRING: 32, PREF_INVALID: 0,
    getPrefType: n => (store.has(n) ? 32 : 0),
    getStringPref: n => store.get(n),
    setStringPref: (n, v) => { store.set(n, v); observer?.observe(null, 'nsPref:changed', n); },
    clearUserPref: n => { store.delete(n); observer?.observe(null, 'nsPref:changed', n); },
    addObserver: (_p, o) => { observer = o; },
    removeObserver: () => { observer = null; },
  } };
  const p = new FirefoxPrefs(Services);
  const seen = [];
  p.on('appearance.radius', v => seen.push(v));
  p.set('appearance.radius', 18);
  assert.equal(store.get('vitre.appearance.radius'), '18');
  assert.equal(p.get('appearance.radius'), 18);
  p.set('appearance.radius', undefined);
  assert.equal(p.get('appearance.radius', 'dflt'), 'dflt');
  assert.deepEqual(seen, [18, undefined]);
  p.dispose();
});

test('the release source names this build and asks GitHub without credentials', async () => {
  const requests = [];
  const win = {
    Services: { appinfo: { version: '153.9.0' } },
    fetch: async (url, options) => { requests.push({ url, options }); return { ok: url === RELEASES_API, json: async () => ({ tag_name: 'v154.0.0' }) }; },
  };
  const prefs = rev => ({ get: (k, f) => (k === 'revision' ? rev : f) });
  assert.equal(firefoxRelease(win, prefs(undefined)).version, '153.9.0');
  assert.equal(firefoxRelease(win, prefs(2)).version, '153.9.0-2');
  assert.equal(firefoxRelease(win, prefs('junk')).version, '153.9.0');
  assert.equal(firefoxRelease(win, prefs(-1)).version, '153.9.0');
  const source = firefoxRelease(win, prefs(0));
  assert.deepEqual(await source.latest(), { tag_name: 'v154.0.0' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.credentials, 'omit');
  win.fetch = async () => ({ ok: false, status: 403 });
  await assert.rejects(source.latest(), /403/, 'a refusal is no answer');
});

function fakeWindow({ os = 'WINNT', build = '22631', user = {} } = {}) {
  const values = new Map(Object.entries(user));
  const attrs = new Map();
  return {
    attrs, values,
    Services: {
      appinfo: { OS: os },
      sysinfo: { getProperty: k => { if (k === 'build') return build; throw new Error(k); } },
      prefs: {
        setBoolPref: (k, v) => values.set(k, v),
        setIntPref: (k, v) => values.set(k, v),
        getBoolPref: (k, d) => values.get(k) ?? d,
        getIntPref: (k, d) => values.get(k) ?? d,
        prefHasUserValue: k => values.has(k),
        clearUserPref: k => values.delete(k),
      },
    },
    document: { documentElement: { setAttribute: (k, v) => attrs.set(k, v) } },
  };
}

test('the glass looks the same on every system, and the window is never see-through', () => {
  for (const win of [fakeWindow(), fakeWindow({ build: '19045' }), fakeWindow({ os: 'Linux' })]) {
    const w = new FirefoxWindow(win);
    assert.deepEqual(w.backdrops, ['clear', 'frosted', 'solid']);
    for (const kind of ['clear', 'frosted', 'solid']) {
      assert.equal(w.setBackdrop(kind), kind);
      assert.equal(win.attrs.get('vitre-backdrop'), kind);
    }
    assert.equal(win.values.size, 0, 'no system backdrop is asked for');
  }
  assert.equal(new FirefoxWindow(fakeWindow()).setBackdrop('junk'), 'solid');
});

test('the acrylic backdrop an older Vitre set for frosted is undone', () => {
  const win = fakeWindow({ user: { 'widget.windows.mica': true, 'widget.windows.mica.toplevel-backdrop': 2 } });
  new FirefoxWindow(win).setBackdrop('frosted');
  assert.equal(win.values.size, 0);
});

test('a system backdrop set by hand is left alone', () => {
  const win = fakeWindow({ user: { 'widget.windows.mica': true, 'widget.windows.mica.toplevel-backdrop': 1 } });
  new FirefoxWindow(win).setBackdrop('clear');
  assert.equal(win.values.get('widget.windows.mica'), true);
  assert.equal(win.values.get('widget.windows.mica.toplevel-backdrop'), 1);
});

test('the window buttons minimize, maximize or restore, and close through Firefox', () => {
  const calls = [];
  const listeners = new Map();
  const win = {
    STATE_MAXIMIZED: 1, windowState: 3,
    minimize: () => calls.push('minimize'),
    maximize: () => { calls.push('maximize'); win.windowState = 1; },
    restore: () => { calls.push('restore'); win.windowState = 3; },
    BrowserCommands: { tryToCloseWindow: () => calls.push('try close') },
    close: () => calls.push('close'),
    addEventListener: (t, fn) => listeners.set(t, fn),
    removeEventListener: t => listeners.delete(t),
  };
  const w = new FirefoxWindow(win);
  let changes = 0;
  const off = w.on('change', () => changes++);
  w.minimize();
  assert.equal(w.maximized, false);
  w.toggleMaximize();
  assert.equal(w.maximized, true);
  w.toggleMaximize();
  w.close();
  assert.deepEqual(calls, ['minimize', 'maximize', 'restore', 'try close'], 'closing asks Firefox, which may confirm');
  listeners.get('sizemodechange')();
  assert.equal(changes, 1);
  off();
  assert.equal(listeners.size, 0);
});

test('full screen counts as maximized, and a page that fills the screen is told apart from it (issue #189)', async () => {
  const marks = new Set();
  let observer = null;
  const win = {
    fullScreen: false, STATE_MAXIMIZED: 1, windowState: 3, toolbar: { visible: true },
    document: { documentElement: { hasAttribute: name => marks.has(name) } },
    MutationObserver: class { constructor(fn) { observer = this; this.fn = fn; } observe(el, options) { this.options = options; } disconnect() { this.gone = true; } },
    addEventListener() {}, removeEventListener() {},
  };
  const w = new FirefoxWindow(win);
  await w.fillScreen();
  assert.equal(win.fullScreen, true);
  assert.equal(w.maximized, true);
  assert.equal(w.pageFills, false);
  w.toggleMaximize();
  assert.equal(win.fullScreen, false, 'the middle button leaves it');

  let changes = 0;
  const off = w.on('change', () => changes++);
  marks.add('inDOMFullscreen');
  assert.deepEqual(observer.options.attributeFilter, ['inDOMFullscreen']);
  observer.fn();
  assert.equal(changes, 1);
  assert.equal(w.pageFills, true);
  off();
  assert.equal(observer.gone, true);

  assert.equal(w.single, false);
  marks.add('taskbartab');
  assert.equal(w.single, true, 'a site on the taskbar is one page');
  marks.delete('taskbartab');

  win.toolbar.visible = false;
  assert.equal(w.single, true, 'and so is a popup');
  await w.fillScreen();
  assert.equal(win.fullScreen, false, 'a popup keeps the size its site asked for');
});

test('navigation uses Firefox commands and reports when back or forward change', () => {
  const calls = [];
  let observed = null, disconnected = false;
  const win = {
    document: { getElementById: id => ({ id }) },
    MutationObserver: class { constructor(fn) { this.fn = fn; observed = this; } observe(el) { (this.els ??= []).push(el.id); } disconnect() { disconnected = true; } },
    BrowserCommands: { back: () => calls.push('back'), forward: () => calls.push('forward'), reload: () => calls.push('reload'), home: () => calls.push('home') },
    gBrowser: { canGoBack: true, canGoForward: false },
  };
  const nav = new FirefoxNav(win);
  assert.deepEqual(observed.els, ['Browser:Back', 'Browser:Forward']);
  nav.back(); nav.forward(); nav.reload(); nav.home();
  assert.deepEqual(calls, ['back', 'forward', 'reload', 'home']);
  assert.deepEqual(nav.state(), { canGoBack: true, canGoForward: false });
  let changes = 0;
  nav.on('change', () => changes++);
  observed.fn();
  assert.equal(changes, 1);
  nav.dispose();
  assert.ok(disconnected);
});

function photoWindow({ cancel = false, path = 'C:\\Users\\me\\Pictures\\Lake.JPEG', size = 1000, broken = false } = {}) {
  const files = new Map([['/profile/vitre-backgrounds/background-1.png', 1]]);
  const ops = [];
  const fp = { init() {}, appendFilter() {}, open: cb => cb(cancel ? 1 : 0), file: { path }, files: [{ path }] };
  return {
    files, ops,
    Ci: { nsIFilePicker: { modeOpen: 0, returnOK: 0, returnCancel: 1 } },
    Cc: { '@mozilla.org/filepicker;1': { createInstance: () => fp } },
    PathUtils: { profileDir: '/profile', filename: p => p.split(/[\\/]/).at(-1), join: (...p) => p.join('/'), toFileURI: p => `file://${p}` },
    IOUtils: {
      stat: async () => ({ size }),
      makeDirectory: async d => ops.push(['mkdir', d]),
      copy: async (a, b) => { ops.push(['copy', a, b]); files.set(b, 1); },
      getChildren: async () => [...files.keys()],
      remove: async p => { ops.push(['remove', p]); files.delete(p); },
      read: async () => new Uint8Array(4),
      readUTF8: async p => `text of ${p}`,
      write: async (p, bytes) => files.set(p, bytes.length),
    },
    Blob, Uint8Array,
    FileReader: class { async readAsDataURL(blob) { this.result = `data:image/webp;base64,${btoa(await blob.text())}`; this.onload(); } },
    createImageBitmap: async () => { if (broken) throw new Error('not an image'); return { width: 400, height: 300, close() {} }; },
    OffscreenCanvas: class {
      constructor(w, hgt) { ops.push(['canvas', w, hgt]); }
      getContext() { return { drawImage: (_, ...at) => ops.push(['draw', ...at]) }; }
      async convertToBlob() { return new Blob(['small']); }
    },
  };
}

test('a profile photo is kept as a small square from its middle', async () => {
  const win = photoWindow();
  const files = new FirefoxFiles(win);
  const name = await files.pickPicture();
  assert.match(name, /^picture-\d+\.webp$/);
  assert.deepEqual(win.ops.filter(([op]) => op === 'draw'), [['draw', 50, 0, 300, 300, 0, 0, 128, 128]]);
  assert.equal(files.pictureUrl(name), `file:///profile/vitre-pictures/${name}`);
  assert.equal(win.files.get(`/profile/vitre-pictures/${name}`), 5);
  for (const bad of ['', '🦊', '../picture-1.webp', 'picture-1.png']) assert.equal(files.pictureUrl(bad), null, bad);
  assert.equal(await new FirefoxFiles(photoWindow({ cancel: true })).pickPicture(), null);
  await assert.rejects(new FirefoxFiles(photoWindow({ broken: true })).pickPicture(), { reason: 'That file could not be read as a photo' });
});

test('icons come from SVG files or a pack, and one for a site from a photo too', async () => {
  const path = 'C:\\icons\\search.svg';
  const files = new FirefoxFiles(photoWindow({ path }));
  assert.deepEqual(await files.openIcons(), [{ name: 'search.svg', text: `text of ${path}` }]);
  assert.equal(await files.openSvg(), `text of ${path}`);
  assert.deepEqual(await files.pickSiteIcon(), { svg: `text of ${path}` });
  const win = photoWindow();
  assert.deepEqual(await new FirefoxFiles(win).pickSiteIcon(), { photo: `data:image/webp;base64,${btoa('small')}` });
  assert.deepEqual(win.ops.filter(([op]) => op === 'draw'), [['draw', 50, 0, 300, 300, 0, 0, 64, 64]]);
  const cancelled = new FirefoxFiles(photoWindow({ cancel: true }));
  assert.deepEqual([await cancelled.openIcons(), await cancelled.openSvg(), await cancelled.pickSiteIcon()], [[], null, null]);
  await assert.rejects(new FirefoxFiles(photoWindow({ path, size: 5 * 1024 * 1024 })).openSvg(), { reason: 'That file is too large' });
  await assert.rejects(new FirefoxFiles(photoWindow({ path: 'C:\\a.gif' })).pickSiteIcon(), { reason: 'Use a JPEG, PNG, WebP or AVIF photo' });
});

test('a background photo is copied into the profile and only the newest is kept', async () => {
  const win = photoWindow();
  const files = new FirefoxFiles(win);
  const name = await files.pickImage();
  assert.match(name, /^background-\d+\.jpg$/);
  assert.deepEqual([...win.files.keys()], [`/profile/vitre-backgrounds/${name}`]);
  assert.equal(files.imageUrl(name), `file:///profile/vitre-backgrounds/${name}`);
  for (const bad of ['', null, '../x.jpg', 'https://example.com/background-1.jpg', 'background-1.gif']) assert.equal(files.imageUrl(bad), null, String(bad));
  assert.equal(await new FirefoxFiles(photoWindow({ cancel: true })).pickImage(), null);
  await assert.rejects(new FirefoxFiles(photoWindow({ path: 'C:\\a.gif' })).pickImage(), { reason: 'Use a JPEG, PNG, WebP or AVIF photo' });
  await assert.rejects(new FirefoxFiles(photoWindow({ size: 50 * 1024 * 1024 })).pickImage(), { reason: 'That photo is over 40 MB' });
});

test('downloads: running, how far along, and done once when the last is over and any of them arrived', async () => {
  let view;
  const list = { addView: async v => { view = v; }, removeView: async () => {} };
  const downloads = new FirefoxDownloads({ ALL: 'all', getList: async () => list });
  await new Promise(r => setTimeout(r, 0));
  const seen = [];
  downloads.on('change', e => seen.push(e));
  view.onDownloadAdded({ stopped: true, succeeded: true });
  assert.equal(seen.length, 0, 'earlier downloads change nothing');
  const d = { stopped: false, hasProgress: true, currentBytes: 25, totalBytes: 100 };
  view.onDownloadAdded(d);
  d.currentBytes = 25.4; view.onDownloadChanged(d);
  d.currentBytes = 64; view.onDownloadChanged(d);
  Object.assign(d, { stopped: true, succeeded: true, currentBytes: 100 }); view.onDownloadChanged(d);
  assert.deepEqual(seen, [
    { active: 1, progress: 0.25, done: false },
    { active: 1, progress: 0.64, done: false },
    { active: 0, progress: null, done: true },
  ]);
  const failed = { stopped: false, hasProgress: false };
  view.onDownloadAdded(failed);
  Object.assign(failed, { stopped: true, succeeded: false }); view.onDownloadChanged(failed);
  assert.deepEqual(seen.slice(3), [{ active: 1, progress: null, done: false }, { active: 0, progress: null, done: false }]);
  const good = { stopped: false, hasProgress: false }, bad = { stopped: false, hasProgress: false };
  view.onDownloadAdded(good); view.onDownloadAdded(bad);
  Object.assign(good, { stopped: true, succeeded: true }); view.onDownloadChanged(good);
  assert.equal(seen.at(-1).done, false, 'one is still on its way');
  view.onDownloadRemoved(bad);
  assert.deepEqual(seen.at(-1), { active: 0, progress: null, done: true });
  downloads.dispose();
});

test('a download that begins is told of once, in the window it began in (issue #307)', async () => {
  let view, front = null;
  const old = { stopped: false, target: { path: 'C:\\old.zip' } };
  const list = { addView: v => { view = v; v.onDownloadAdded(old); }, removeView: () => {} };
  const win = { ChromeUtils: { importESModule: () => ({ BrowserWindowTracker: { getTopWindow: () => front } }) } };
  const downloads = new FirefoxDownloads({ getList: async () => list }, { win }), names = [];
  downloads.on('start', ({ name }) => names.push(name));
  await new Promise(r => setTimeout(r, 0));
  front = win;
  view.onDownloadChanged(old);
  const paper = { stopped: true, target: { path: 'C:\\a folder\\paper.pdf' } };
  view.onDownloadAdded(paper);
  assert.deepEqual(names, [], 'nor one that waits to begin, or ran before the window opened');
  paper.stopped = false; view.onDownloadChanged(paper); view.onDownloadChanged(paper);
  paper.stopped = true; view.onDownloadChanged(paper);
  paper.stopped = false; view.onDownloadChanged(paper);
  assert.deepEqual(names, ['paper.pdf'], 'and not again when it goes on after a pause');
  front = {};
  view.onDownloadAdded({ stopped: false, target: { path: 'C:\\other.pdf' } });
  assert.deepEqual(names, ['paper.pdf']);
  downloads.dispose();
});

test('an icon that Firefox draws small is asked for in the size Vitre shows', () => {
  const svg = 'moz-remote-image://?url=data%3Aimage%2Fsvg%2Bxml%2C%3Csvg+width%3D%2216%22%2F%3E&height=16&width=16&colorScheme=dark';
  assert.equal(sharpIcon(svg), svg.replace('height=16&width=16', 'height=64&width=64'));
  assert.equal(sharpIcon('data:image/png;base64,width=16'), 'data:image/png;base64,width=16');
  assert.equal(sharpIcon(''), '');
});

test('a tab that has no page yet does not take the others with it', () => {
  const gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser });
  tabs.open({ url: 'https://a.example/' });
  const coming = tabs.open({ url: 'about:blank', background: true });
  const { linkedBrowser } = gBrowser.tabs[1];
  // Like Firefox while a session is being restored.
  Object.defineProperty(linkedBrowser, 'contentPrincipal', { get() { throw new TypeError('this.contentDocument is null'); } });
  assert.equal(tabs.list().length, 2);
  assert.equal(tabs.get(coming).written, false);
});

test('a tab that was not loaded since the start has the address of its page', () => {
  const gBrowser = fakeGBrowser(), saved = new WeakMap();
  const tabs = new FirefoxTabs({ gBrowser, SessionStore: { getCustomTabValue: () => '', getLazyTabValue: (tab, key) => (key === 'url' ? saved.get(tab) : undefined) } });
  tabs.open({ url: 'https://a.example/' });
  const waiting = tabs.open({ url: 'about:blank', background: true }), home = tabs.open({ url: 'about:blank', background: true });
  for (const tab of gBrowser.tabs.slice(1)) tab.attrs.set('pending', '');
  gBrowser.tabs[1].image = 'page-icon:https://b.example/';
  saved.set(gBrowser.tabs[1], 'https://b.example/');
  assert.equal(tabs.get(waiting).url, 'https://b.example/');
  assert.notEqual(tabs.get(waiting).icon, '');
  assert.equal(tabs.get(home).url, 'about:blank');
});

test('a tab in the reader is still on the page that is read (issue #235)', () => {
  const page = 'https://news.example/story', gBrowser = fakeGBrowser();
  const tabs = new FirefoxTabs({ gBrowser, ReaderMode: { getOriginalUrl: url => new URL(url).searchParams.get('url') } });
  assert.equal(tabs.get(tabs.open({ url: `about:reader?url=${encodeURIComponent(page)}` })).url, page);
  assert.equal(tabs.get(tabs.open({ url: 'about:reader?nothing' })).url, 'about:reader?nothing');
});

test('a zoom somebody makes is told apart from one that comes with the page (issue #216)', async () => {
  const page = url => ({ zoom: 1, currentURI: { spec: url } });
  const shop = page('https://shop.example/'), news = page('https://news.example/');
  const win = new EventTarget(), observers = [];
  Object.assign(win, {
    gBrowser: { selectedBrowser: shop }, ZoomManager: { getZoomForBrowser: b => b.zoom },
    Services: { obs: { addObserver: fn => observers.push(fn), removeObserver: fn => observers.splice(observers.indexOf(fn), 1) } },
  });
  const zoom = new FirefoxZoom(win, { usual: async () => 1 }), seen = [];
  zoom.on('change', ({ byHand }) => seen.push([zoom.state().percent, zoom.state().zoomed, byHand]));
  const set = async (browser, to) => { browser.zoom = to; win.dispatchEvent(new Event('FullZoomChange')); await new Promise(setImmediate); };
  const applied = async browser => { for (const fn of observers) fn(browser); await new Promise(setImmediate); };

  await set(shop, 1.2);          // Firefox remembered it for this site
  await applied(shop);
  await set(shop, 1.3);          // Ctrl and +
  await set(shop, 1);
  assert.deepEqual(seen.splice(0), [[120, true, false], [130, true, true], [100, false, true]]);

  news.zoom = 1.5;               // the other tab, which was zoomed before
  win.gBrowser.selectedBrowser = news;
  await applied(news);
  news.currentURI = { spec: 'https://news.example/today' };
  await set(news, 1.1);          // another page in it: not applied yet
  assert.deepEqual(seen.splice(0), [[150, true, false], [110, true, false]]);

  news.currentURI = { spec: 'about:blank' };
  await applied(news);
  await set(news, 2);
  assert.deepEqual(seen, [[100, false, false]], 'nothing to zoom on the start page');
  zoom.dispose();
  assert.equal(observers.length, 0);
});
