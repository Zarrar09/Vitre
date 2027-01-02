// Boots Vitre in a Firefox browser window. Loaded by the dev loader or by the fork build.

import { createFirefoxHost } from './host.mjs';
import { registerPointerActor } from './pointer.mjs';
import { registerDraftActor } from './unsaved.mjs';
import { allowBuiltInAddonsInPrivate } from './addons.mjs';
import { wireBlocker } from './blocker.mjs';
import { wireBookmarkStar } from './bookmark-star.mjs';
import { WindowControls } from './window-controls.mjs';
import { inWindow } from './in-window.mjs';
import { TileFocus } from './tile-focus.mjs';
import { TileBar } from './tile-bar.mjs';
import { TileGlide } from './tile-glide.mjs';
import { TileHome } from './tile-home.mjs';
import { BarCover } from './bar-cover.mjs';
import { wireLibrary } from './library-commands.mjs';
import { FindBarOptions } from './find-bar.mjs';
import { FoundWords } from './found-words.mjs';
import { MenuMotion } from './menu-motion.mjs';
import { quietMenuBar } from './menu-bar.mjs';
import { importFromBrowser } from './import.mjs';
import { mainMenu } from './main-menu.mjs';
import { PageMenu } from './page-menu.mjs';
import { raiseCurtain } from './curtain/boot.mjs';
import { Dialogs } from './dialogs.mjs';
import { OwnPages } from './own-pages.mjs';
import { PanelPlace } from './panel-place.mjs';
import { SidePanel } from './side-panel.mjs';
import { linkLoaded } from '../../dress.mjs';
import { mount } from '../../vitre.mjs';
import { isHomePage } from '../../core/address.mjs';
import { isHome } from '../../core/tabs.mjs';
import { iconUrl } from '../../ui/icon.mjs';
import { WindowHandle } from '../../ui/window-handle.mjs';

const win = globalThis;
const doc = win.document;
// Firefox's own parts: its window, then its menus and panels, its find bar, an extension's panel.
const EMPTY = 'about:blank';        // as every tab is to begin with
const COMES_BACK_MS = 700;
const STYLES = ['firefox.css', 'linux-ground.css', 'popups.css', 'find-bar.css', 'message-bar.css', 'side-panel.css'];

function boot() {
  registerPointerActor(win.ChromeUtils);
  registerDraftActor(win.ChromeUtils);
  const host = createFirefoxHost(win);

  const hostStyles = Promise.all(STYLES.map(file => {
    const css = doc.createElementNS('http://www.w3.org/1999/xhtml', 'link');
    css.rel = 'stylesheet';
    css.href = new URL(file, import.meta.url).href;
    const loaded = linkLoaded(css);
    doc.documentElement.append(css);
    return loaded;
  }));

  // Vitre's layer covers the web content area. It ignores the pointer except on its own surfaces. It
  // is in the body, as only there it can be between the page and Firefox's toolbar (firefox.css).
  const content = doc.getElementById('tabbrowser-tabbox');
  const root = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
  root.id = 'vitre-root';
  doc.body.append(root);

  // By how far its top and bottom are from the window's, which a window that changes its size leaves as
  // they are: everything in the layer would be laid out twice for each step of it (issue #453).
  const place = () => {
    const { top, bottom } = doc.getElementById('browser').getBoundingClientRect();
    const at = { top: `${top}px`, bottom: `${win.innerHeight - bottom}px` };
    for (const [side, value] of Object.entries(at)) if (root.style[side] !== value) root.style[side] = value;
  };
  hostStyles.then(place);   // Vitre shows after that, so there is no hurry before
  new win.ResizeObserver(place).observe(doc.getElementById('browser'));

  // No tab bar. Firefox's own vertical tabs mode hides the tab strip the same way, and in
  // that mode it shows the window controls in the navigation toolbar, so Vitre gets one
  // slim row on every platform. Firefox may reset the attribute when its sidebar updates.
  const toolbox = doc.getElementById('navigator-toolbox');
  const hideTabStrip = () => { if (!toolbox.hasAttribute('tabs-hidden')) toolbox.setAttribute('tabs-hidden', 'true'); };
  hideTabStrip();
  new win.MutationObserver(hideTabStrip).observe(toolbox, { attributes: true, attributeFilter: ['tabs-hidden'] });
  // Nor does the Tab key stop in it. With these left, it would turn back at the toolbar.
  for (const stop of doc.querySelectorAll('#TabsToolbar toolbartabstop')) stop.remove();

  // Firefox's own urlbar, hidden until Ctrl+L, Alt+D, F6 or the top edge (issue #46).
  // Firefox already focuses it on those keys; the site info and permission panels count as
  // still using the bar while they are open.
  const urlbar = doc.getElementById('urlbar');
  const panelOpenFrom = el => [...doc.querySelectorAll('panel, menupopup')].some(p => p.state === 'open' && p.anchorNode && el.contains(p.anchorNode));
  const addressBar = {
    target: doc.documentElement,
    bar: urlbar,
    input: doc.getElementById('urlbar-input'),
    popupOpen: () => urlbar.hasAttribute('open'),
    busy: () => panelOpenFrom(urlbar),
    leave: () => host.window.focusPage(),
  };

  let blocker = null;
  win.vitre = mount({
    host,
    root,
    content,
    themeTargets: [doc.documentElement],
    addressBar,
    hostStyles,
    actions: {
      openExtensions: () => win.BrowserAddonUI?.openAddonsMgr('addons://list/extension'),
      clearBrowsingData: () => win.Sanitizer.showUI(win),
      openBrowserSettings: () => win.openPreferences?.(),
      // Whether that is a start page, or the window around one. In a split one side can be.
      isHome: target => {
        const el = inWindow(win, target);
        if (!el?.closest?.('#tabbrowser-tabbox')) return false;
        const tab = win.gBrowser.getTabForBrowser(el.closest('browser'));
        const { model } = win.vitre;
        return tab ? model.showsHome(model.get(host.tabs.idOf(tab))) : model.showsHome();
      },
      openBrowserShortcuts: () => win.switchToTabHavingURI('about:keyboard', true),
      hostMenu: () => mainMenu(win),
      importFromBrowser: () => importFromBrowser(win),
      // Firefox's own command keeps its new tab rules (position, container). It returns
      // nothing, so it must not be chained with ?? or a second tab opens (issue #104).
      bookmarkPage: () => win.PlacesCommandHook?.bookmarkPage(),
      // uBlock Origin's panel, from the sidebar's shield (blocker.mjs).
      openBlocker: anchor => blocker?.open(anchor),
      // The sidebar stays while a panel of Firefox's hangs from it: the blocker's, the star's.
      panelOpenFrom,
      // container: the id of the one it goes in, if any. Firefox then puts the cursor in the
      // address bar, as for every new tab.
      newTab: ({ background = false, container } = {}) => {
        if (background) return host.tabs.open({ background: true });
        if (container) return win.openTrustedLinkIn(win.BROWSER_NEW_TAB_URL, 'tab', { userContextId: Number(container) });
        if (win.BrowserCommands?.openTab) win.BrowserCommands.openTab();
        else host.tabs.open({});
      },
    },
  });
  // The notch is a button, but not one of the toolbar's: Tab goes on from it (issue #201).
  win.vitre.dock?.notch.setAttribute('keyNav', 'false');
  doc.addEventListener('popuphidden', () => win.vitre.addressBar?.settle());
  wireBookmarkStar(win);
  quietMenuBar(win, { about: () => win.vitre.settingsPage.open('about') });
  wireLibrary(win, { history: () => win.vitre.library.open('history'), downloads: () => win.vitre.library.open('downloads') });
  if (win.vitre.sidebar?.shieldBtn) blocker = wireBlocker({ win, sidebar: win.vitre.sidebar });
  // Firefox does not scroll its suggestions, which Vitre caps to the window's height.
  urlbar.addEventListener('keyup', () => urlbar.querySelector('.urlbarView-row[selected]')?.scrollIntoView({ block: 'nearest' }));
  const buttons = doc.querySelector('#nav-bar .titlebar-buttonbox-container');
  const controls = buttons && new WindowControls({ root, target: doc.documentElement, controls: buttons, iconUrl });
  const handle = new WindowHandle({ root, target: doc.documentElement });
  // Taking hold of the window beside the address bar is a press beside it, so the bar goes. Windows
  // keeps that press for itself, and Firefox only says that there was one.
  win.addEventListener('draggableregionleftmousedown', () => {
    if (urlbar.contains(doc.activeElement) && !win.vitre.addressBar.home) addressBar.leave();
  });
  // The window buttons live in the sidebar while it shows, so Firefox's own step aside then. The
  // address bar makes way for a sidebar that stays, so it is told the side and the room too.
  const mirror = () => {
    const { dataset, style } = doc.documentElement;
    dataset.vtSidebar = root.dataset.vtSidebar ?? '';
    dataset.vtSide = root.dataset.vtSide ?? 'left';
    style.setProperty('--vt-sidebar-room', root.style.getPropertyValue('--vt-sidebar-room'));
  };
  mirror();
  new win.MutationObserver(mirror).observe(root, { attributes: true, attributeFilter: ['data-vt-sidebar', 'data-vt-side', 'style'] });
  // While settings, search, bookmarks, the library, a profile or the launcher is open, Vitre's layer goes over
  // Firefox's toolbar (firefox.css), so the address bar at home is not in front of it. One that only
  // fades is told apart: the bar can have the keyboard again by then.
  // They are children of the root, and what changes deeper in it, as something always does, is not looked at.
  const OVER = ':is(.vt-settings, .vt-search, .vt-marks, .vt-library, .vt-split, .vt-launcher, .vt-profile-veil):not([hidden])';
  const overlay = records => {
    if (!records.some(({ target }) => target === root || target.parentNode === root)) return;
    const over = [...root.children].filter(el => el.matches(OVER));
    if (over.length) doc.documentElement.dataset.vtOverlay = over.every(el => el.classList.contains('vt-closing')) ? 'leaving' : 'open';
    else delete doc.documentElement.dataset.vtOverlay;
  };
  new win.MutationObserver(overlay).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  const { tiles } = host.tabs;
  const parts = [
    blocker, controls, handle,
    new BarCover({ win, root, bar: urlbar }),
    new FindBarOptions({ win }),
    new FoundWords({ win, settings: win.vitre.settings }),
    new PageMenu({ win, vitre: win.vitre, iconUrl }),
    new MenuMotion({ win, motion: win.vitre.motion }),
    new PanelPlace({ win, root }),
    new SidePanel({ win, settings: win.vitre.settings }),
    new Dialogs({ win, covered: on => (on ? win.vitre.hotkeys.suspend() : win.vitre.hotkeys.resume()) }),
    new OwnPages({ win }),
    new TileBar({ win, tiles }),
    new TileHome({ win, tabs: host.tabs, model: win.vitre.model }),
    new TileGlide({ win, tiles, motion: win.vitre.motion.behind(() => win.vitre.settings.get('motion.tabs')) }),
    new TileFocus({ win, tiles, enabled: () => win.vitre.settings.get('tabs.tileFollow') }),
  ];
  // What was made last goes first, and the host last of all.
  win.addEventListener('unload', () => {
    for (const part of parts.reverse()) part?.dispose();
    win.vitre?.dispose();
    host.dispose();
    win.vitre = null;
  }, { once: true });
  doc.documentElement.setAttribute('vitre', 'true');
  // Off the startup path: once per profile, then two pref reads per window.
  win.requestIdleCallback(() => allowBuiltInAddonsInPrivate(win).catch(e => console.error('Vitre: built-in add-ons in private windows', e)));
}

// Settles once the first tab has what it opens with. Until a start page is in it, the tab is Firefox's
// grey and the address bar not where it belongs. Any other page takes as long as its site does, so
// nothing waits for that, and not for long where the last tabs come back.
async function firstPage({ model }) {
  const opens = await win.gBrowserInit.uriToLoadPromise, comesBack = !opens;
  if (!isHomePage(opens) || opens === EMPTY) return;
  const isIn = () => { const tab = model.active(); return !!tab && tab.url !== EMPTY && (isHome(tab) || !isHomePage(tab.url)); };
  if (isIn()) return;
  await new Promise(done => {
    const off = model.on('change', () => { if (isIn()) { off(); done(); } });
    if (comesBack) win.setTimeout(() => { off(); done(); }, COMES_BACK_MS);
  });
}

// The curtain goes up once Vitre is behind it, and also if it could not come (curtain/boot.mjs).
async function start() {
  try {
    boot();
    await Promise.all([win.vitre.ready, firstPage(win.vitre)]);
    await new Promise(done => win.requestAnimationFrame(done));     // all of it in its place
  } finally { raiseCurtain(win, win.vitre?.motion); }
}

if (doc.readyState === 'complete') start();
else win.addEventListener('load', start, { once: true });
