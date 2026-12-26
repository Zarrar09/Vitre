// What every window and page of Vitre's own stands on: the styles, and the settings, the motion and
// the look that come from them, put on the element that holds it all. A browser window has it by
// mount() in vitre.mjs. Smaller ones, such as the messages at the corner of the screen, take only this
// and so do not load the rest of the interface.

import { Settings } from './core/settings.mjs';
import { SCHEMA, SCHEMA_VERSION, MIGRATIONS } from './core/schema.mjs';
import { Motion } from './core/motion.mjs';
import { alignGlass } from './ui/glass-align.mjs';
import { Look } from './ui/look.mjs';

export const linkLoaded = link => new Promise(done => { link.onload = link.onerror = () => done(); });

// paths: from this folder. Resolves once every sheet is in, or has failed: the rest shows either way.
export function loadStyles(doc, paths) {
  const added = [];
  for (const path of paths) {
    if (doc.querySelector(`link[data-vitre="${path}"]`)) continue;
    const link = doc.createElementNS('http://www.w3.org/1999/xhtml', 'link');
    link.rel = 'stylesheet';
    link.href = new URL(path, import.meta.url).href;
    link.dataset.vitre = path;
    added.push(linkLoaded(link));
    doc.head?.append(link) ?? doc.documentElement.append(link);
  }
  return Promise.all(added);
}

// host: its prefs and platform, and files and window where it has them (core/host.mjs). targets: other
// elements that carry the look as well. undress() takes it all off again.
export function dress(root, { host, targets = [] }) {
  root.classList.add('vitre');
  const settings = new Settings(host.prefs, SCHEMA, { version: SCHEMA_VERSION, migrations: MIGRATIONS, platform: host.platform });
  const motion = new Motion({ mode: settings.get('motion.mode'), speed: settings.get('motion.speed') });
  const look = new Look({ root, targets, settings, host, motion: motion.behind(() => settings.get('motion.looks')) });
  root.dataset.vtMotion = motion.effective;
  const unsubs = [
    settings.on('motion.mode', v => { motion.mode = v; }),
    settings.on('motion.speed', v => { motion.speed = v; }),
    // Also follows the OS reduced motion setting while running.
    motion.onChange(effective => { root.dataset.vtMotion = effective; }),
    alignGlass(root),
  ];
  return { settings, motion, look, undress() {
    for (const unsub of unsubs) unsub();
    settings.dispose();
    motion.dispose();
    look.dispose();
    delete root.dataset.vtMotion;
    root.classList.remove('vitre');
  } };
}
