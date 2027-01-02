// What a window shows until Vitre is in it (issue #371). The first window is on the screen while
// Firefox still loads into it, so Firefox's own tab strip and toolbar would show for a moment. The
// curtain is Vitre's background, as the settings have it, and nothing else.
//
// A start draws it twice: in the empty window Firefox opens first of all (engine/patches/0022), and
// with load.js in the browser window that takes its place, before there is anything in that to see.

import { backgroundOf } from '../../../ui/scenes.mjs';
import { applyTheme } from '../../../ui/theme.mjs';
import { FirefoxFiles } from '../files.mjs';
import { FirefoxPrefs } from '../prefs.mjs';

const DRAWN = 'data-vt-curtain';
const SHEETS = ['../../../ui/glass.css', './curtain.css', '../linux-ground.css'].map(path => new URL(path, import.meta.url).href);
const GIVES_UP_MS = 5000;       // should Vitre not come, the window is still one to work with
const BAR_AWAY = '[data-vt-addressbar="auto"]:not([data-vt-urlbar="shown"])';      // as firefox.css has it
const COMES_IN = [{ opacity: 0.4 }, { opacity: 1 }];      // softly, but in sight from the first frame

export function drawCurtain(win) {
  const el = win.document.documentElement, { windowUtils } = win;
  const prefs = new FirefoxPrefs(Services), get = name => prefs.get(`appearance.${name}`);
  // Right now, and not once they have loaded.
  for (const sheet of SHEETS) windowUtils.loadSheetUsingURIString(sheet, windowUtils.AUTHOR_SHEET);
  el.classList.add('vitre-tokens');
  applyTheme(el, { theme: get('theme'), background: backgroundOf(get, new FirefoxFiles(win)) });
  el.setAttribute(DRAWN, '');
  prefs.dispose();
  win.setTimeout(() => raiseCurtain(win), GIVES_UP_MS);
}

// motion: for what was behind it to come in with, or null for all at once.
export async function raiseCurtain(win, motion = null) {
  const { document: doc, windowUtils } = win, el = doc.documentElement;
  if (!el.hasAttribute(DRAWN)) return;
  el.removeAttribute(DRAWN);
  // The address bar is in Firefox's top layer, and not in what the body fades. Where the last tabs come
  // back to a page it is away already, and would show for as long as it fades.
  const behind = [doc.body, el.matches(BAR_AWAY) ? null : doc.getElementById('urlbar')].filter(Boolean);
  await Promise.all(behind.map(part => motion?.animate(part, COMES_IN, { spring: 'snappy' })));
  for (const sheet of SHEETS) windowUtils.removeSheetUsingURIString(sheet, windowUtils.AUTHOR_SHEET);
}
