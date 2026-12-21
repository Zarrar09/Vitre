// Boots Vitre in a Firefox browser window. Loaded by the dev loader or by the fork build.

import { createFirefoxHost } from './host.mjs';
import { registerPointerActor } from './pointer.mjs';
import { allowBuiltInAddonsInPrivate } from './addons.mjs';
import { wireBlocker } from './blocker.mjs';
import { WindowControls } from './window-controls.mjs';
import { TileFocus } from './tile-focus.mjs';
import { TileBar } from './tile-bar.mjs';
import { BarCover } from './bar-cover.mjs';
import { wireLibrary } from './library-commands.mjs';
import { FindBarOptions } from './find-bar.mjs';
import { PageMenu } from './page-menu.mjs';
import { Dialogs } from './dialogs.mjs';
import { OwnPages } from './own-pages.mjs';
import { QuestionPlace } from './questions.mjs';
import { mount, linkLoaded } from '../../vitre.mjs';

const win = globalThis;
const doc = win.document;
// Firefox's own parts: its window, then its menus and panels, then its find bar.
const STYLES = ['firefox.css', 'popups.css', 'find-bar.css'];

function boot() {
  registerPointerActor(win.ChromeUtils);
  const host = createFirefoxHost(win);

  const hostStyles = Promise.all(STYLES.map(file => {
    const css = doc.createElementNS('http://www.w3.org/1999/xhtml', 'link');
    css.rel = 'stylesheet';
    css.href = new URL(file, import.meta.url).href;
    const loaded = linkLoaded(css);
    doc.documentElement.append(css);
    return loaded;
  }));

  // Vitre's layer covers the web content area. It ignores the pointer except on its own surfaces.
  const content = doc.getElementById('tabbrowser-tabbox');
  const root = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
  root.id = 'vitre-root';
  doc.documentElement.append(root);

  const place = () => {
    const r = doc.getElementById('browser').getBoundingClientRect();
    root.style.top = `${r.top}px`;
    root.style.height = `${r.height}px`;
  };
  place();
  new win.ResizeObserver(place).observe(doc.getElementById('browser'));

  // No tab bar. Firefox's own vertical tabs mode hides the tab strip the same way, and in
  // that mode it shows the window controls in the navigation toolbar, so Vitre gets one
  // slim row on every platform. Firefox may reset the attribute when its sidebar updates.
  const toolbox = doc.getElementById('navigator-toolbox');
  const hideTabStrip = () => { if (!toolbox.hasAttribute('tabs-hidden')) toolbox.setAttribute('tabs-hidden', 'true'); };
  hideTabStrip();
  new win.MutationObserver(hideTabStrip).observe(toolbox, { attributes: true, attributeFilter: ['tabs-hidden'] });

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
    leave: () => win.gBrowser.selectedBrowser.focus(),
  };

  // How Firefox writes the shortcut of one of its keys here, or ''.
  const shortcutOf = id => { const key = doc.getElementById(id); return key ? win.ShortcutUtils.prettifyShortcut(key) : ''; };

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
      // What Firefox keeps behind its own menu button.
      hostMenu: () => [
        { label: 'Reopen closed tab', keys: shortcutOf('key_restoreLastClosedTabOrWindowOrSession'),
          disabled: !win.SessionStore?.getClosedTabCountForWindow(win), run: () => win.SessionWindowUI.undoCloseTab(win) },
      ],
      // Firefox's own command keeps its new tab rules (position, container). It returns
      // nothing, so it must not be chained with ?? or a second tab opens (issue #104).
      bookmarkPage: () => win.PlacesCommandHook?.bookmarkPage(),
      // uBlock Origin's panel, from the sidebar's shield (blocker.mjs).
      openBlocker: anchor => blocker?.open(anchor),
      // The sidebar stays while a panel of Firefox's hangs from it: the blocker's, the star's.
      panelOpenFrom,
      newTab: ({ background = false } = {}) => {
        if (background) return host.tabs.open({ background: true });
        if (win.BrowserCommands?.openTab) win.BrowserCommands.openTab();
        else host.tabs.open({});
      },
    },
  });
  doc.addEventListener('popuphidden', () => win.vitre.addressBar?.settle());
  wireBookmarkStar(win, doc);
  wireLibrary(win, { history: () => win.vitre.library.open('history'), downloads: () => win.vitre.library.open('downloads') });
  if (win.vitre.sidebar?.shieldBtn) blocker = wireBlocker({ win, sidebar: win.vitre.sidebar });
  // Firefox does not scroll its suggestions, which Vitre caps to the window's height.
  urlbar.addEventListener('keyup', () => urlbar.querySelector('.urlbarView-row[selected]')?.scrollIntoView({ block: 'nearest' }));
  const buttons = doc.querySelector('#nav-bar .titlebar-buttonbox-container');
  const controls = buttons && new WindowControls({ root, target: doc.documentElement, controls: buttons });
  // The window buttons live in the sidebar while it shows, so Firefox's own step aside then.
  const mirror = () => { doc.documentElement.dataset.vtSidebar = root.dataset.vtSidebar ?? ''; };
  mirror();
  new win.MutationObserver(mirror).observe(root, { attributes: true, attributeFilter: ['data-vt-sidebar'] });
  // While settings, search, bookmarks, the library or the launcher is open, Vitre's layer goes over
  // Firefox's toolbar (firefox.css), so the address bar at home is not in front of it.
  const overlay = () => {
    const open = !!root.querySelector(':scope > :is(.vt-settings, .vt-search, .vt-marks, .vt-library, .vt-split, .vt-launcher):not([hidden])');
    doc.documentElement.toggleAttribute('data-vt-overlay', open);
  };
  new win.MutationObserver(overlay).observe(root, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  const barCover = new BarCover({ win, bar: urlbar });
  win.vitre.pad.onPlace(box => barCover.cover(box));
  const parts = [new FindBarOptions({ win }), new PageMenu({ win, vitre: win.vitre }), new QuestionPlace({ win, root }), new Dialogs({ win }), new OwnPages({ win })];
  const tileBar = new TileBar({ win, tiles: host.tabs.tiles });
  const tileFocus = new TileFocus({ win, tiles: host.tabs.tiles, enabled: () => win.vitre.settings.get('tabs.tileFollow') });
  win.addEventListener('unload', () => {
    blocker?.dispose();
    tileFocus.dispose();
    tileBar.dispose();
    for (const part of parts) part.dispose();
    controls?.dispose();
    barCover.dispose();
    win.vitre?.dispose();
    host.dispose();
    win.vitre = null;
  }, { once: true });
  doc.documentElement.setAttribute('vitre', 'true');
  // Off the startup path: once per profile, then two pref reads per window.
  win.requestIdleCallback(() => allowBuiltInAddonsInPrivate(win).catch(e => console.error('Vitre: built-in add-ons in private windows', e)));
}

if (doc.readyState === 'complete') boot();
else win.addEventListener('load', boot, { once: true });

// Firefox's star sits in the address bar, which Vitre keeps out of sight on pages. The
// sidebar's star stands in for it (issue #104): it follows Firefox's starred state, and
// Firefox's bookmark panel (Ctrl+D or the star) opens from it while the sidebar shows.
function wireBookmarkStar(win, doc) {
  const ui = win.BookmarkingUI;
  const ffStar = doc.getElementById('star-button');
  const sidebar = win.vitre?.sidebar;
  if (!ui || !ffStar || !sidebar?.starBtn) return;
  const sync = () => sidebar.setStarred(ffStar.hasAttribute('starred'));
  new win.MutationObserver(sync).observe(ffStar, { attributes: true, attributeFilter: ['starred'] });
  sync();
  const original = Object.getOwnPropertyDescriptor(ui, 'anchor');
  if (!original?.get || !original.configurable) return;
  Object.defineProperty(ui, 'anchor', {
    configurable: true,
    get() {
      const star = sidebar.starBtn;
      const shown = win.vitre.dock?.state !== 'hidden' && !star.hidden && star.getClientRects().length;
      return shown ? star : original.get.call(this);
    },
  });
}
