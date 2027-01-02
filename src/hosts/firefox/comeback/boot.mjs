// The page after Vitre closed by accident, in place of Firefox's about:sessionrestore (issue #333).
// Firefox opens it by itself then, with the session that was in an input of the page.

import { isHomePage } from '../../../core/address.mjs';
import { isAgain, onlyWith, tabsOf } from '../../../core/comeback.mjs';
import { PET_NAMES } from '../../../core/pet.mjs';
import { ComeBack } from '../../../ui/comeback.mjs';
import { NotchRunStrip } from '../../../ui/notch-run.mjs';
import { dress, loadStyles } from '../../../dress.mjs';
import { crashNoteFrom } from '../crash-note.mjs';
import { FirefoxFiles } from '../files.mjs';
import { pageIcon } from '../icons.mjs';
import { FirefoxPrefs } from '../prefs.mjs';

const BEST = 'state.runBest';
const { SessionStore } = ChromeUtils.importESModule('resource:///modules/sessionstore/SessionStore.sys.mjs');

const win = window, root = document.body, data = document.getElementById('sessionData');
const prefs = new FirefoxPrefs(Services);
const { settings, motion } = dress(root, { host: { prefs, files: new FirefoxFiles(win) } });
root.classList.add('vt-comeback-page');

function show(session) {
  const tabs = tabsOf(session), browserWindow = win.browsingContext.topChromeWindow, { gBrowser } = browserWindow;
  const kind = settings.get('notch.pet'), name = PET_NAMES[kind];
  const game = new NotchRunStrip({ kind: name ? kind : 'cat', motion, root, best: { get: () => prefs.get(BEST) ?? 0, set: score => prefs.set(BEST, score) } });
  const icon = tab => (/^(data:image|chrome:|resource:)/.test(tab.icon) ? tab.icon : pageIcon(tab.url));

  function restore(kept) {
    Services.obs.notifyObservers(null, 'sessionstore-initiating-manual-restore');
    const state = JSON.stringify(onlyWith(session, kept));
    if (gBrowser.tabs.length === 1) { SessionStore.setWindowState(browserWindow, state, true); return; }
    // Other tabs are open here by now, so it comes back in a window of its own.
    const other = browserWindow.openDialog(browserWindow.location, '_blank', 'chrome,dialog=no,all');
    const opened = (subject, topic) => {
      if (subject !== other) return;
      Services.obs.removeObserver(opened, topic);
      SessionStore.setWindowState(other, state, true);
      gBrowser.removeTab(gBrowser.getTabForBrowser(win.docShell.chromeEventHandler));
    };
    Services.obs.addObserver(opened, 'browser-delayed-startup-finished');
  }

  // Nothing was open to ask about.
  if (tabs.every(tab => isHomePage(tab.url))) { restore(tabs); return; }

  const again = isAgain(session);
  const page = new ComeBack({
    tabs: tabs.map(tab => ({ ...tab, icon: icon(tab) })), again, pet: name?.toLowerCase() ?? '', game: game.el,
    report: crashNoteFrom(browserWindow, { tabs: tabs.length, again }),
    does: { restore, fresh: () => browserWindow.BrowserCommands.home() },
  });
  root.append(page.el);
  game.el.focus({ focusVisible: false });
  keys(page, game);
  // Saved with the tab from now on.
  data.dispatchEvent(new win.Event('input', { bubbles: true }));
}

// Enter brings everything back and Space plays, wherever the focus is not on a button of its own.
function keys(page, game) {
  const isOwn = ({ target }) => target.closest('button, input') && target !== game.el;
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Enter' && !e.target.closest('button:not(.vt-run)')) { e.preventDefault(); page.restore(); }
    if (![' ', 'ArrowUp'].includes(e.key) || isOwn(e)) return;
    e.preventDefault();
    if (!e.repeat) game.press();
  });
  document.addEventListener('keyup', e => { if ([' ', 'ArrowUp'].includes(e.key) && !isOwn(e)) { e.preventDefault(); game.release(); } });
}

const styles = loadStyles(document, ['ui/glass.css', 'ui/soft-edges.css', 'ui/confetti.css', 'ui/comeback.css', 'ui/contrast.css']);
const loaded = document.readyState === 'complete' ? null : new Promise(done => win.addEventListener('load', done, { once: true }));
Promise.all([styles, loaded]).then(() => { if (data.value) show(JSON.parse(data.value)); });
