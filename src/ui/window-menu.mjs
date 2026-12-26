// The window's own menu (issue #330), for a right click where nothing else is: beside the tabs in
// the sidebar, on the top bar, at the top edge and on home. Those places move the window, so
// Windows takes them for its title bar and would open its menu there.

import { pointerIn } from './dom.mjs';
import { Menu, grouped } from './menu.mjs';
import { formatCombo } from '../core/hotkeys.mjs';
import { MAX_SPACES } from '../core/spaces.mjs';

const BAR = '.vt-topbar, .vt-topstrip', STRIP = '.vt-handle';
const PRESSED = 'button, input, [role="button"]';

const clock = time => new Date(time).toLocaleTimeString(undefined, { timeStyle: 'short' });

// host: what is asked of it is optional. open: { tab(), settings(page) }.
export function windowItems({ host, settings, open }) {
  const keys = combo => formatCombo(combo, host.platform);
  const { spaces, closedTabs, alerts } = host, stays = !settings.get('sidebar.autoHide');
  const last = closedTabs?.recent()[0];
  return grouped([
    { label: 'New tab', keys: keys('Mod+T'), run: open.tab },
    closedTabs && { label: 'Reopen closed tab', keys: keys('Mod+Shift+T'), disabled: !last, run: () => closedTabs.reopen(last.id) },
    spaces && spaces.list.length < MAX_SPACES && { label: 'New space', run: () => spaces.add() },
  ], [
    { label: stays ? 'Tuck the sidebar away' : 'Keep the sidebar open', keys: keys(settings.get('hotkeys.sidebar')), run: () => settings.set('sidebar.autoHide', stays) },
    alerts?.quietUntil && { label: `Messages are quiet until ${clock(alerts.quietUntil)}`, icon: 'reset', run: () => alerts.quiet(0) },
  ], [
    { label: 'Change the look', run: () => open.settings('appearance') },
    { label: 'Vitre settings', keys: keys(settings.get('hotkeys.settings')), run: () => open.settings() },
  ]);
}

export class WindowMenu {
  #root; #items; #isHome; #menu = null;

  // items(): what is in it. isHome(target): whether that is a page with nothing on it, which is
  // the host's and has a menu of its own.
  constructor({ root, items, isHome = () => false }) {
    this.#root = root;
    this.#items = items;
    this.#isHome = isHome;
    root.addEventListener('contextmenu', this.#onRoot);
    root.ownerDocument.defaultView.addEventListener('contextmenu', this.#onWindow, true);
  }

  // In Vitre's layer: the sidebar has seen to its own by now.
  #onRoot = e => { if (!e.defaultPrevented && !e.target.closest(PRESSED) && (e.target.closest(BAR) || this.#onStrip(e))) this.#open(e); };
  // Below it.
  #onWindow = e => {
    if (this.#root.contains(e.target) || !(this.#isHome(e.target) || this.#onStrip(e))) return;
    e.stopPropagation();
    e.stopCrossProcessForwarding?.();   // or a page of another process would open its menu as well
    this.#open(e);
  };

  // At rest the strip lets the pointer through to the page, but the window is moved by it all the same.
  #onStrip(e) {
    const strip = this.#root.querySelector(STRIP)?.getBoundingClientRect(), { x, y } = this.#at(e);
    return !!strip && x >= strip.left && x < strip.right && y >= strip.top && y < strip.bottom;
  }

  #at(e) { return pointerIn(this.#root.ownerDocument.defaultView, e); }

  #open(e) {
    e.preventDefault();
    const { x, y } = this.#at(e);
    (this.#menu ??= new Menu(this.#root)).open(this.#items(), x, y, { label: 'Window' });
  }

  dispose() {
    this.#root.removeEventListener('contextmenu', this.#onRoot);
    this.#root.ownerDocument.defaultView.removeEventListener('contextmenu', this.#onWindow, true);
    this.#menu?.dispose();
  }
}
