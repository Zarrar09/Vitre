// Vitre entry point. Both the dev harness and the Firefox chrome call mount().

import { Settings } from './core/settings.mjs';
import { SCHEMA, SCHEMA_VERSION, MIGRATIONS, PAGES } from './core/schema.mjs';
import { Motion } from './core/motion.mjs';
import { TabModel } from './core/tabs.mjs';
import { OpenedBehind } from './core/opened-behind.mjs';
import { applyTheme, clearTheme } from './ui/theme.mjs';
import { Sidebar } from './ui/sidebar.mjs';
import { SidebarDock } from './ui/notch.mjs';
import { NotchIsland } from './ui/island.mjs';
import { NotchPet } from './ui/pet.mjs';
import { SplitPicker } from './ui/split-picker.mjs';
import { LinkDrop } from './ui/link-drop.mjs';
import { TileDrop } from './ui/tile-drop.mjs';
import { WindowDrop } from './ui/window-drop.mjs';
import { registerTileKeys } from './ui/tile-keys.mjs';
import { alignGlass } from './ui/glass-align.mjs';
import { NotchTools } from './ui/notch-tools.mjs';
import { downloadsCard, extensionsCard } from './ui/notch-lists.mjs';
import { GlassLens } from './ui/lens.mjs';
import { Hotkeys, formatCombo } from './core/hotkeys.mjs';
import { NOTCH_KEYS, notchTabs } from './core/notch-tabs.mjs';
import { Launcher } from './ui/launcher.mjs';
import { UnloadScheduler } from './core/unload.mjs';
import { SettingsPage } from './ui/settings-page.mjs';
import { startRows } from './ui/start-rows.mjs';
import { CursorSet } from './ui/cursor-set.mjs';
import { PicturePicker } from './ui/picture-picker.mjs';
import { profilePicture, sitePicture } from './ui/picture-subjects.mjs';
import { ColourPanel } from './ui/colour-panel.mjs';
import { IconPanel } from './ui/icon-panel.mjs';
import { IconSet } from './ui/icon-set.mjs';
import { sceneUrl } from './ui/scenes.mjs';
import { setSymbols } from './ui/site-icon.mjs';
import { PARTS, partColours } from './core/part-colours.mjs';
import { UpdateChecker } from './core/updates.mjs';
import { Notice } from './ui/notice.mjs';
import { askEntries, sayExtensionAsks } from './ui/extension-asks.mjs';
import { Switcher } from './ui/switcher.mjs';
import { Search } from './core/search.mjs';
import { SearchLauncher } from './ui/search.mjs';
import { LibraryPanel } from './ui/library-panel.mjs';
import { libraryViews } from './ui/library-views.mjs';
import { PadWindow } from './ui/pad-window.mjs';
import { areaKeys } from './ui/area-keys.mjs';
import { keysToPage } from './ui/page-focus.mjs';
import { MemoryDocuments } from './core/host.mjs';
import { AddressBar } from './ui/addressbar.mjs';
import { TopBar } from './ui/top-bar.mjs';
import { ShotFlight } from './ui/shot-flight.mjs';
import { spaceBeside } from './core/spaces.mjs';

const STYLES = ['ui/glass.css', 'ui/sidebar.css', 'ui/launcher.css', 'ui/settings.css', 'ui/settings-tiles.css', 'ui/switcher.css', 'ui/search.css', 'ui/notch-cards.css', 'ui/in-use.css', 'ui/pet.css', 'ui/top-bar.css', 'ui/bookmarks.css', 'ui/library.css', 'ui/pad.css', 'ui/split.css', 'ui/spaces.css', 'ui/picture-picker.css', 'ui/colour-panel.css', 'ui/icon-panel.css', 'ui/part-colours.css', 'ui/shot.css', 'ui/empty-note.css', 'ui/contrast.css'];
const WELCOME_STYLES = ['ui/welcome.css'];
const WELCOMED_KEY = 'state.welcomed';

// Resolves once every sheet is in, or has failed: the rest of Vitre shows either way.
export function loadStyles(doc = document, base = import.meta.url, paths = STYLES) {
  const added = [];
  for (const path of paths) {
    const href = new URL(path, base).href;
    if (doc.querySelector(`link[data-vitre="${path}"]`)) continue;
    const link = doc.createElementNS('http://www.w3.org/1999/xhtml', 'link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.vitre = path;
    added.push(linkLoaded(link));
    doc.head?.append(link) ?? doc.documentElement.append(link);
  }
  return Promise.all(added);
}

export const linkLoaded = link => new Promise(done => { link.onload = link.onerror = () => done(); });

// host: see src/core/host.mjs. root: element that holds the Vitre UI.
// content: element that holds web content, offset when the sidebar is docked.
// themeTargets: extra elements that should carry the theme variables, such as the
// Firefox document element so the address bar can use the same glass tokens.
// addressBar: the host's address bar parts, see src/ui/addressbar.mjs. Optional.
// hostStyles: settles when the host's own sheet is in.
export function mount({ host, root, content = null, styles = true, actions = {}, themeTargets = [], addressBar = null, hostStyles = null }) {
  // Nothing shows, or can be measured, before it has its styles: the notch used to take the
  // width of the window for its own and sweep across it at startup (issue #150).
  root.style.display = 'none';
  const styled = Promise.all([styles ? loadStyles(root.ownerDocument) : null, hostStyles]);
  root.classList.add('vitre');

  const settings = new Settings(host.prefs, SCHEMA, { version: SCHEMA_VERSION, migrations: MIGRATIONS, platform: host.platform });
  const motion = new Motion({ mode: settings.get('motion.mode'), speed: settings.get('motion.speed') });
  const model = new TabModel(host.tabs);

  for (const el of themeTargets) el.classList.add('vitre-tokens');
  const theme = () => {
    const values = {
      theme: settings.get('appearance.theme'),
      accent: settings.get('appearance.accent'),
      blur: settings.get('appearance.blur'),
      opacity: settings.get('appearance.opacity'),
      radius: settings.get('appearance.radius'),
      transparency: settings.get('appearance.transparency'),
      tint: settings.get('appearance.tint'),
      icons: settings.get('appearance.siteIcons'),
      parts: Object.fromEntries(Object.keys(PARTS).map(part => [part, partColours(settings, part)])),
      background: background(),
    };
    for (const el of [root, ...themeTargets]) applyTheme(el, values);
    backdrop();
  };
  // A picture of Vitre's own is shown as the user's photo is, with everything that goes with one.
  const background = () => {
    const kind = settings.get('appearance.background'), scene = sceneUrl(kind);
    if (scene) return { kind: 'photo', image: scene };
    return { kind, color: settings.get('appearance.backgroundColor'), image: host.files?.imageUrl?.(settings.get('appearance.backgroundImage')) ?? null };
  };
  // How the glass over Vitre's background looks (issues #86 and #100): clear or frosted,
  // or solid with reduced transparency.
  const reducedQuery = root.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-transparency: reduce)');
  const backdrop = () => {
    if (!host.window) return;
    const t = settings.get('appearance.transparency');
    const reduced = t === 'reduced' || (t === 'system' && !!reducedQuery?.matches);
    root.dataset.vtBackdrop = host.window.setBackdrop(reduced ? 'solid' : settings.get('appearance.sidebarGlass'));
  };
  reducedQuery?.addEventListener?.('change', backdrop);
  theme();
  root.dataset.vtMotion = motion.effective;
  const unsubs = [
    settings.on('*', ({ key }) => { if (key.startsWith('appearance.')) theme(); }),
    settings.on('motion.mode', v => { motion.mode = v; }),
    settings.on('motion.speed', v => { motion.speed = v; }),
    // Also follows the OS reduced motion setting while running.
    motion.onChange(effective => { root.dataset.vtMotion = effective; }),
    alignGlass(root),
  ];

  const vitre = { host, root, content, settings, motion, model };
  vitre.unloader = new UnloadScheduler({ model, settings, memory: host.memory, now: host.now });
  const files = host.files ?? null;
  // Which icons are drawn, and the ones given to sites (issue #59). They are part of how Vitre is
  // set up, so a private window has them too, but it writes down no site.
  setSymbols(host.symbols);
  vitre.icons = new IconSet({ settings, prefs: host.prefs, store: host.documents?.('vitre-icons', { ofSettings: true }) ?? new MemoryDocuments(), doc: root.ownerDocument });
  // The small panels to choose things in are made when they are first asked for.
  const choose = (anchor, subject) => (vitre.picturePicker ??= new PicturePicker({ motion, root })).toggle(anchor, subject);
  const choosePicture = anchor => choose(anchor, profilePicture({ settings, files }));
  const chooseSiteIcon = host.isPrivate ? null : (site, anchor) => choose(anchor, sitePicture({ icons: vitre.icons, files, site }));
  const panels = {
    colours: { label: 'Colours of each part', icon: 'appearance', toggle: anchor => (vitre.colourPanel ??= new ColourPanel({ settings, motion, root })).toggle(anchor) },
    icons: { label: 'Vitre\u2019s icons and your own', icon: 'image', toggle: anchor => (vitre.iconPanel ??= new IconPanel({ icons: vitre.icons, settings, files, motion, root })).toggle(anchor) },
  };
  // History and downloads (issue #158), of what the host has.
  const library = libraryViews({ host, model, leave: () => vitre.library.close({ restore: false }), seen: () => vitre.island?.seen(), clearMore: actions.clearBrowsingData });
  vitre.library = new LibraryPanel({ views: library, motion, root });
  // The pad to write and draw on (issue #112).
  vitre.pad = new PadWindow({ root, motion, prefs: host.prefs, settings, store: host.documents?.('vitre-pad') ?? new MemoryDocuments(), platform: host.platform });
  const windowControls = typeof host.window?.minimize === 'function' ? host.window : null;
  const newTab = options => (actions.newTab ? actions.newTab(options) : host.tabs.open(options));
  const resetZoom = host.zoom ? () => host.zoom.reset() : null;
  const keyOf = id => (settings.schema[`hotkeys.${id}`] ? `hotkeys.${id}` : null);
  const sidebar = new Sidebar({ model, spaces: host.spaces ?? null, containers: host.containers ?? null, isPrivate: host.isPrivate, settings, motion, bookmarks: host.bookmarks ?? null, nav: host.nav ?? null,
    windowControls, actions: {
      openSettings: () => vitre.settingsPage.open(),
      openAddressBar: () => vitre.addressBar?.show({ focus: true }),
      resetZoom,
      extensionAsks: () => (host.extensionAsks ? askEntries(host.extensionAsks) : []),
      split: id => vitre.split?.open(id),
      choosePicture: host.isPrivate ? null : choosePicture, chooseSiteIcon, choosingPicture: () => !!vitre.picturePicker?.isOpen, files,
      windowsMenu: () => [
        ...Object.values(library).map(({ id, name }) => ({ id, name, open: from => vitre.library.open(id, { from }) })),
        { id: 'pad', name: 'Notes', open: from => vitre.pad.open({ from }) },
      ].map(({ id, name, open }) => ({ label: name, keys: keyOf(id) ? formatCombo(settings.get(keyOf(id)), host.platform) : '', run: () => open(sidebar.menuBtn) })),
      ...actions,
    } });
  root.append(sidebar.el);
  vitre.sidebar = sidebar;
  vitre.dock = new SidebarDock({ sidebar, root, content, settings, motion });
  // Crystal glass: the background bends at the sidebar's edges (issue #48).
  vitre.lens = root.ownerDocument?.defaultView?.ResizeObserver ? new GlassLens({ panel: sidebar.el, settings, motion }) : null;
  // The notch's widgets (issue #105): a timer, a stopwatch, a clock, media and the way to the pad.
  vitre.notchTools = new NotchTools({ prefs: host.prefs, settings, model, tabs: host.tabs, now: host.now, notify: host.notify ?? null, lists: {
    ...(host.downloads?.recent ? { downloads: on => downloadsCard({ downloads: host.downloads, openAll: () => vitre.library.open('downloads', { from: vitre.dock.notch }), ...on }) } : {}),
    ...(host.extensions ? { extensions: on => extensionsCard({ extensions: host.extensions, asks: host.extensionAsks ?? null, openAll: actions.openExtensions, ...on }) } : {}),
  } });
  vitre.island = vitre.dock.island = new NotchIsland({ notch: vitre.dock.notch, model, tabs: host.tabs, downloads: host.downloads ?? null, settings,
    tools: vitre.notchTools, motion, isPrivate: host.isPrivate,
    actions: { newTab, resetZoom, focusPage: () => host.window?.focusPage?.(), panelOpenFrom: actions.panelOpenFrom,
      openBookmarks: sidebar.bookmarks ? from => sidebar.bookmarks.toggle({ from }) : null,
      windows: { note: from => vitre.pad.toggle({ from }) } } });
  vitre.pet = new NotchPet({ root, settings, prefs: host.prefs, motion, model, island: vitre.island, downloads: host.downloads ?? null, tools: vitre.notchTools, now: host.now });

  // A page that fills the screen, such as a video, has all of it (issue #189). So has the one page
  // of a site's popup, where there are no tabs to look after (issue #201).
  if (host.window) {
    const fills = () => {
      const on = !!host.window.pageFills || !!host.window.single;
      root.toggleAttribute('data-vt-page-fills', on);
      vitre.dock.stepAside(on);
    };
    unsubs.push(host.window.on('change', fills));
    if (host.window.focusPage) unsubs.push(keysToPage(root, () => host.window.focusPage()));
    fills();
    if (settings.get('layout.openFullScreen')) host.window.fillScreen?.();
  }

  // The page in front was bookmarked: the sidebar shows it, or the notch while that is away.
  if (host.bookmarks) unsubs.push(host.bookmarks.on('change', ({ added = [] } = {}) => {
    if (!added.some(b => b.url === model.active()?.url)) return;
    if (vitre.dock.state === 'hidden') vitre.island.saved(); else sidebar.saved();
  }));

  // A picture that was taken of the page flies into the notch, which says that it was copied, or
  // into the menu button while the sidebar is there (issue #303).
  if (host.screenshots) {
    const hidden = () => vitre.dock.state === 'hidden';
    const flight = new ShotFlight({ root, motion: motion.behind(() => settings.get('motion.screenshots')),
      goal: () => (vitre.dock.aside ? null : hidden() ? vitre.dock.notch : sidebar.menuBtn) });
    host.screenshots.onKept(({ way, picture, box }) => {
      const tells = way === 'copy' && hidden() && !vitre.dock.aside && vitre.island.tells;
      flight.fly({ picture, box }).then(() => { if (tells) { vitre.island.copied(); flight.say('Screenshot copied'); } });
      return tells;
    });
  }

  // A tab was opened behind the page: the notch says so while the sidebar, which has it, is away.
  const behind = new OpenedBehind(model);
  behind.on('open', ids => { if (vitre.dock.state === 'hidden') vitre.island.opened(ids); });
  unsubs.push(() => behind.dispose());

  // How far the page in front is zoomed (issue #216): the sidebar says so for as long as it is, and
  // the notch for a moment when somebody zooms while the sidebar is away.
  if (host.zoom) {
    const zoomed = ({ byHand = false } = {}) => {
      const state = host.zoom.state();
      sidebar.setZoom(state);
      if (byHand && vitre.dock.state === 'hidden') vitre.island.zoomed(state.percent);
    };
    unsubs.push(host.zoom.on('change', zoomed));
    zoomed();
  }

  const launcher = new Launcher({ model, settings, motion, root, getPointer: host.pointer, newTab: actions.newTab });
  vitre.launcher = launcher;

  const hotkeys = new Hotkeys({ settings, platform: host.platform });
  hotkeys.register('sidebar', 'hotkeys.sidebar', { when: () => !vitre.dock.aside, onDown: () => vitre.dock.toggle() });
  hotkeys.register('unloadTab', 'hotkeys.unloadTab', { onDown: () => { const tab = model.active(); if (tab) sidebar.unload(tab.id); } });
  hotkeys.register('launcher', 'hotkeys.launcher', {
    onDown: () => (launcher.isOpen ? launcher.advance(1) : launcher.open()),
    onRelease: () => { if (launcher.isOpen && settings.get('launcher.trigger') === 'hold') launcher.pick(); },
  });
  if (sidebar.bookmarks) hotkeys.register('bookmarks', 'hotkeys.bookmarks', { onDown: () => sidebar.bookmarks.toggle({ from: vitre.dock.state === 'hidden' ? vitre.dock.notch : sidebar.bookmarksBtn }) });
  for (const id of Object.keys(library).filter(keyOf)) hotkeys.register(id, keyOf(id), { onDown: () => vitre.library.toggle(id) });
  hotkeys.register('pad', 'hotkeys.pad', { onDown: () => vitre.pad.toggle({ from: vitre.dock.state === 'hidden' ? vitre.dock.notch : null }) });
  hotkeys.register('settings', 'hotkeys.settings', { onDown: () => vitre.settingsPage.toggle() });
  if (host.spaces) {
    const several = () => host.spaces.list.length > 1;
    const go = step => host.spaces.switchTo(spaceBeside(host.spaces, step, { round: true }));
    hotkeys.register('nextSpace', 'hotkeys.nextSpace', { when: several, onDown: () => go(1) });
    hotkeys.register('previousSpace', 'hotkeys.previousSpace', { when: several, onDown: () => go(-1) });
  }
  // Several pages at once, as tiles (issue #49).
  if (host.tabs.split && !host.window?.single) {
    vitre.split = new SplitPicker({ root, model, tabs: host.tabs, motion });
    registerTileKeys({ hotkeys, settings, model, tabs: host.tabs, picker: vitre.split, root });
    if (content) sidebar.dropPlaces.push(new TileDrop({ root, content, sidebar: sidebar.el, model, tabs: host.tabs }));
  }
  if (host.tabs.moveToWindow && !host.window?.single) sidebar.dropPlaces.push(new WindowDrop({ win: root.ownerDocument.defaultView, model, tabs: host.tabs }));
  if (host.droppedLinks) vitre.linkDrop = new LinkDrop({ root, sidebar, dock: vitre.dock, links: host.droppedLinks });
  // Tabs pinned to the notch (issue #115): a shortcut pins the current one, Alt+1 to Alt+5
  // open them in the order they were pinned.
  hotkeys.register('notchPin', 'hotkeys.notchPin', { when: () => !!host.tabs.setNotch, onDown: () => { const tab = model.active(); if (tab) host.tabs.setNotch(tab.id, !(tab.notch > 0)); } });
  for (let n = 1; n <= NOTCH_KEYS; n++) {
    hotkeys.register(`notchTab${n}`, null, {
      combo: `Alt+${n}`,
      when: () => settings.get('notch.jumpKeys') && notchTabs(model.all()).length >= n,
      onDown: () => host.tabs.activate(notchTabs(model.all())[n - 1].id),
    });
  }
  // Ctrl+Tab in recently used order. Off in Firefox order, so the key falls through to Firefox.
  const switcher = new Switcher({ model, settings, motion, root });
  vitre.switcher = switcher;
  hotkeys.register('switchTabs', 'hotkeys.switchTabs', {
    hold: true,
    when: () => switcher.enabled,
    onDown: e => switcher.press(e.shiftKey),
    onRelease: () => switcher.commit(),
  });
  // One search across tabs, bookmarks and history, issue #52.
  vitre.search = new SearchLauncher({
    search: new Search({ model, bookmarks: host.bookmarks ?? null, history: host.history ?? null }),
    settings, motion, root,
    actions: {
      activate: id => host.tabs.activate(id),
      open: (url, { background = false } = {}) => host.tabs.open({ url, background }),
    },
  });
  hotkeys.register('search', 'hotkeys.search', { onDown: () => vitre.search.toggle() });
  hotkeys.attach(root.ownerDocument.defaultView);
  vitre.hotkeys = hotkeys;

  // The welcome (issue #205) is loaded when it is wanted, and gone again once it is closed.
  let disposed = false;
  vitre.welcome = null;
  const startParts = { startup: host.startup ?? null, importFromBrowser: actions.importFromBrowser ?? null };
  const openWelcome = async () => {
    const [{ Welcome }] = await Promise.all([import('./ui/welcome.mjs'), styles && loadStyles(root.ownerDocument, import.meta.url, WELCOME_STYLES)]);
    if (disposed) return;
    vitre.welcome ??= new Welcome({ root, targets: [root, ...themeTargets], motion,
      parts: { ...startParts, settings, platform: host.platform, addressBar: addressBar?.bar, cheer: () => vitre.pet.cheer() },
      onClose: () => {
        vitre.welcome?.dispose();
        vitre.welcome = null;
        if (model.home()) vitre.addressBar?.show({ focus: true });      // ready to type, as at any start
      } });
    vitre.welcome.open();
  };

  vitre.settingsPage = new SettingsPage({ settings, pages: PAGES, hotkeys, motion, root, files, choosePicture, openUrl: url => host.tabs.open({ url }),
    start: startRows({ ...startParts, openWelcome: host.window?.single ? null : () => { vitre.settingsPage.close(); openWelcome(); } }), cursors: !!host.cursors, browserKeys: actions.openBrowserShortcuts, panels, build: { logo: host.logo, version: host.release?.version } });
  vitre.openSettings = () => vitre.settingsPage.open();


  vitre.cursors = host.cursors ? new CursorSet({ settings, cursors: host.cursors, doc: root.ownerDocument }) : null;

  vitre.updates = new UpdateChecker({
    settings, prefs: host.prefs, release: host.release ?? null, now: host.now,
    onFound: ({ version, url }) => vitre.notice.show('release', { text: `Vitre ${version} is out`, action: 'See release',
      run: () => host.tabs.open({ url }), later: () => vitre.updates.dismiss(version) }),
    onClear: () => vitre.notice.hide('release'),
  });
  vitre.notice = new Notice({ root });
  vitre.updates.start();
  if (host.extensionAsks) unsubs.push(sayExtensionAsks({ asks: host.extensionAsks, root, notice: vitre.notice }));

  // A popup always says whose page it is: it looks like whatever its site wants it to.
  vitre.addressBar = addressBar ? new AddressBar({ settings, root, always: !!host.window?.single, ...addressBar }) : null;
  if (host.window?.focusPage) {
    const toBar = () => vitre.addressBar.show({ focus: true });
    // Home has no page to go to: the bar is what is there.
    const toPage = () => { if (addressBar && model.home()) toBar(); else host.window.focusPage(); };
    unsubs.push(areaKeys({ root, bar: addressBar?.bar ?? null, dock: vitre.dock, go: { bar: toBar, page: toPage } }));
  }
  // Home (issue #55): a start page is the window itself with the bar in the middle. A tab
  // still loading its first page passes through about:blank, which is not home.
  const home = () => vitre.addressBar?.setHome(!!model.home());
  if (vitre.addressBar) { unsubs.push(model.on('change', home)); home(); }

  // The top bar (issue #51), made while it is on and no page has the screen to itself.
  vitre.topBar = null;
  const topBar = () => {
    const show = vitre.dock.aside ? 'off' : settings.get('layout.topBar');
    if (show === 'off') { vitre.topBar?.dispose(); vitre.topBar = null; return; }
    vitre.topBar ??= new TopBar({ root, targets: [root, ...themeTargets], settings, motion, parts: {
      model, nav: host.nav ?? null, spaces: host.spaces ?? null, window: windowControls, now: host.now ?? Date.now, actions: {
        newTab, search: () => vitre.search.toggle(), launcher: () => launcher.open(),
        openAddressBar: vitre.addressBar ? () => vitre.addressBar.show({ focus: true }) : null,
        bookmarks: sidebar.bookmarks ? from => sidebar.bookmarks.toggle({ from }) : null,
      },
    } });
    vitre.topBar.place({ hides: show === 'auto hide' });
  };
  unsubs.push(settings.on('layout.topBar', topBar));
  if (host.window) unsubs.push(host.window.on('change', topBar));
  topBar();

  // Once, on the first start of a new profile.
  if (host.startup?.first && !host.isPrivate && !host.window?.single && !host.prefs.get(WELCOMED_KEY, false)) {
    host.prefs.set(WELCOMED_KEY, true);
    styled.then(openWelcome);
  }

  vitre.dispose = () => {
    disposed = true;
    for (const u of unsubs) u();
    vitre.welcome?.dispose();
    vitre.topBar?.dispose();
    vitre.addressBar?.dispose();
    vitre.updates.dispose();
    vitre.notice.dispose();
    hotkeys.detach();
    vitre.unloader.dispose();
    vitre.settingsPage.dispose();
    vitre.colourPanel?.dispose();
    vitre.iconPanel?.dispose();
    vitre.picturePicker?.dispose();
    vitre.icons.dispose();
    vitre.cursors?.dispose();
    launcher.dispose();
    switcher.dispose();
    vitre.search.dispose();
    vitre.library.dispose();
    vitre.pad.dispose();
    vitre.split?.dispose();
    vitre.linkDrop?.dispose();
    vitre.pet.dispose();
    vitre.island.dispose();
    vitre.notchTools.dispose();
    vitre.lens?.dispose();
    vitre.dock.dispose();
    sidebar.dispose();
    model.dispose();
    settings.dispose();
    motion.dispose();
    for (const el of [root, ...themeTargets]) clearTheme(el);
    for (const el of themeTargets) el.classList.remove('vitre-tokens');
    delete root.dataset.vtMotion;
    delete root.dataset.vtSidebar;
    delete root.dataset.vtBackdrop;
    reducedQuery?.removeEventListener?.('change', backdrop);
    root.classList.remove('vitre');
  };
  Promise.all([styled, vitre.icons.ready]).then(() => { root.style.removeProperty('display'); vitre.island.refit(); });
  return vitre;
}
