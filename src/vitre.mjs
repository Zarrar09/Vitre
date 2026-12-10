// Vitre entry point. Both the dev harness and the Firefox chrome call mount().

import { Settings } from './core/settings.mjs';
import { SCHEMA, SCHEMA_VERSION, MIGRATIONS } from './core/schema.mjs';
import { Motion } from './core/motion.mjs';
import { TabModel } from './core/tabs.mjs';
import { applyTheme } from './ui/theme.mjs';
import { Sidebar } from './ui/sidebar.mjs';
import { SidebarDock } from './ui/notch.mjs';
import { Hotkeys } from './core/hotkeys.mjs';

const STYLES = ['ui/glass.css', 'ui/sidebar.css'];

export function loadStyles(doc = document, base = import.meta.url) {
  for (const path of STYLES) {
    const href = new URL(path, base).href;
    if (doc.querySelector(`link[data-vitre="${path}"]`)) continue;
    const link = doc.createElementNS('http://www.w3.org/1999/xhtml', 'link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.vitre = path;
    doc.head?.append(link) ?? doc.documentElement.append(link);
  }
}

// host: see src/core/host.mjs. root: element that holds the Vitre UI.
// content: element that holds web content, offset when the sidebar is docked.
export function mount({ host, root, content = null, styles = true, actions = {} }) {
  if (styles) loadStyles(root.ownerDocument);
  root.classList.add('vitre');

  const settings = new Settings(host.prefs, SCHEMA, { version: SCHEMA_VERSION, migrations: MIGRATIONS });
  const motion = new Motion({ mode: settings.get('motion.mode'), speed: settings.get('motion.speed') });
  const model = new TabModel(host.tabs);

  const theme = () => applyTheme(root, {
    theme: settings.get('appearance.theme'),
    accent: settings.get('appearance.accent'),
    blur: settings.get('appearance.blur'),
    opacity: settings.get('appearance.opacity'),
    radius: settings.get('appearance.radius'),
    transparency: settings.get('appearance.transparency'),
  });
  theme();
  const unsubs = [
    settings.on('*', ({ key }) => { if (key.startsWith('appearance.')) theme(); }),
    settings.on('motion.mode', v => { motion.mode = v; }),
    settings.on('motion.speed', v => { motion.speed = v; }),
  ];

  const vitre = { host, root, content, settings, motion, model };
  const sidebar = new Sidebar({ model, settings, motion, actions });
  root.append(sidebar.el);
  vitre.sidebar = sidebar;
  vitre.dock = new SidebarDock({ sidebar, root, content, settings, motion });

  const hotkeys = new Hotkeys({ settings, platform: host.platform });
  hotkeys.register('sidebar', 'hotkeys.sidebar', { onDown: () => vitre.dock.toggle() });
  hotkeys.attach(root.ownerDocument.defaultView);
  vitre.hotkeys = hotkeys;

  vitre.dispose = () => {
    for (const u of unsubs) u();
    hotkeys.detach();
    vitre.dock.dispose();
    sidebar.dispose();
    model.dispose();
    settings.dispose();
    root.classList.remove('vitre');
  };
  return vitre;
}
