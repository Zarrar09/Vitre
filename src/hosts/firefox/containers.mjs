// Container tabs (issue #221): tabs with cookies of their own, so that two accounts of one site
// can be open side by side. Firefox keeps the containers; this is their list, and says which one a
// tab is in.

import { Emitter } from '../../core/emitter.mjs';

const SERVICE = 'resource://gre/modules/ContextualIdentityService.sys.mjs';
const CHANGES = ['contextual-identity-created', 'contextual-identity-updated', 'contextual-identity-deleted'];
const ASKS = 'privacy.userContext.newTabContainerOnLeftClick.enabled';
const NO_COLOUR = '#8e8e93';

export class FirefoxContainers {
  #service; #obs; #win;
  #known = new Map();        // Firefox's number of a container -> what the interface gets
  #events = new Emitter('change');

  // Private windows have none, as they keep nothing of any site.
  static supportedBy(win) {
    return win.Services.prefs.getBoolPref('privacy.userContext.enabled', false) && !win.PrivateBrowsingUtils.isWindowPrivate(win);
  }

  constructor(win) {
    this.#win = win;
    this.#service = win.ChromeUtils.importESModule(SERVICE).ContextualIdentityService;
    this.#obs = win.Services.obs;
    for (const topic of CHANGES) this.#obs.addObserver(this.#changed, topic);
  }

  #changed = () => {
    this.#known.clear();
    this.#events.emit('change');
  };

  get list() { return this.#service.getPublicIdentities().map(({ userContextId }) => this.#get(userContextId)); }

  // The browser's own setting: a press on New tab first asks for the container.
  get asked() { return this.#win.Services.prefs.getBoolPref(ASKS, false); }

  // The one a tab is in, or null. The same object until something about it changes.
  of(tab) { return tab.hasAttribute('usercontextid') ? this.#get(Number(tab.getAttribute('usercontextid'))) : null; }

  // Names, colours, more of them: a page of the browser's own settings.
  manage() { this.#win.openPreferences('paneContainers'); }

  #get(number) {
    if (!this.#known.has(number)) {
      const found = this.#service.getPublicIdentityFromId(number);
      this.#known.set(number, found ? Object.freeze({
        id: String(number),
        name: this.#service.getUserContextLabel(number),
        colour: this.#service.getContainerColorCode(found.color) ?? NO_COLOUR,
      }) : null);
    }
    return this.#known.get(number);
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { for (const topic of CHANGES) this.#obs.removeObserver(this.#changed, topic); }
}
