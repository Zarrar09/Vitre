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

  win.vitre = mount({
    host,
    root,
    content,
    themeTargets: [doc.documentElement],
    actions: {
      newTab: ({ background = false } = {}) => (background ? host.tabs.open({ background: true }) : win.BrowserCommands?.openTab?.() ?? host.tabs.open({})),
    },
  });
  doc.documentElement.setAttribute('vitre', 'true');
}

if (doc.readyState === 'complete') boot();
else win.addEventListener('load', boot, { once: true });
