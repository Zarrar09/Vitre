// Boots Vitre in a Firefox browser window. Loaded by the dev loader or by the fork build.

import { createFirefoxHost } from './host.mjs';
import { registerPointerActor } from './pointer.mjs';
import { mount } from '../../vitre.mjs';

const win = globalThis;
const doc = win.document;

function boot() {
  registerPointerActor(win.ChromeUtils);
  const host = createFirefoxHost(win);

  const css = doc.createElementNS('http://www.w3.org/1999/xhtml', 'link');
  css.rel = 'stylesheet';
  css.href = new URL('./firefox.css', import.meta.url).href;
  doc.documentElement.append(css);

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
  const addressBar = {
    target: doc.documentElement,
    bar: urlbar,
    input: doc.getElementById('urlbar-input'),
    popupOpen: () => urlbar.hasAttribute('open'),
    busy: () => [...doc.querySelectorAll('panel, menupopup')].some(p => p.state === 'open' && p.anchorNode && urlbar.contains(p.anchorNode)),
    leave: () => win.gBrowser.selectedBrowser.focus(),
  };

  win.vitre = mount({
    host,
    root,
    content,
    themeTargets: [doc.documentElement],
    addressBar,
    actions: {
      openExtensions: () => win.BrowserAddonUI?.openAddonsMgr('addons://list/extension'),
      openBrowserSettings: () => win.openPreferences?.(),
      newTab: ({ background = false } = {}) => (background ? host.tabs.open({ background: true }) : win.BrowserCommands?.openTab?.() ?? host.tabs.open({})),
    },
  });
  doc.addEventListener('popuphidden', () => win.vitre.addressBar?.settle());
  // The window buttons live in the sidebar while it shows, so Firefox's own step aside then.
  const mirror = () => { doc.documentElement.dataset.vtSidebar = root.dataset.vtSidebar ?? ''; };
  mirror();
  new win.MutationObserver(mirror).observe(root, { attributes: true, attributeFilter: ['data-vt-sidebar'] });
  // While settings, search or the launcher is open, Vitre's layer goes over Firefox's toolbar
  // (firefox.css), so the address bar at home dims with the rest of the window.
  const overlay = () => {
    const open = !!root.querySelector(':scope > :is(.vt-settings, .vt-search, .vt-launcher):not([hidden])');
    doc.documentElement.toggleAttribute('data-vt-overlay', open);
  };
  new win.MutationObserver(overlay).observe(root, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  win.addEventListener('unload', () => {
    win.vitre?.dispose();
    host.dispose();
    win.vitre = null;
  }, { once: true });
  doc.documentElement.setAttribute('vitre', 'true');
}

if (doc.readyState === 'complete') boot();
else win.addEventListener('load', boot, { once: true });
