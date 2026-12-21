// The installed extensions (issue #159): what each one's toolbar button shows for the tab in
// front, and doing what that button does. The buttons themselves stay in Firefox's toolbar,
// out of sight (firefox.css).

const SIZE = 32;

// Opens an extension's popup from an element of Vitre's, or runs it on the page when it has
// none. Returns 'popup', 'ran', or '' when it has no button or nothing to do here.
export function openAction(win, id, anchor) {
  const action = actionOf(win, id);
  if (!action?.viewId || !win.PanelUI || !anchor) return '';
  const tab = win.gBrowser.selectedTab;
  if (!action.action.isShownForTab(tab)) return '';
  if (!action.action.getPopupUrl(tab)) { action.triggerAction(win); return 'ran'; }
  // What the button's own click sets before its view shows (onBeforeCommand in
  // ext-browserAction.js); the view then loads the popup for the selected tab.
  action.lastClickInfo = { button: 0, modifiers: [] };
  action.openPopupWithoutUserInteraction = false;
  win.PanelUI.showSubView(action.viewId, anchor);
  return 'popup';
}

function parent(win) {
  return win.ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs').ExtensionParent;
}

function actionOf(win, id) {
  const extension = win.WebExtensionPolicy?.getByID(id)?.extension;
  return extension ? parent(win).apiManager.global.browserActionFor?.(extension) ?? null : null;
}

export class FirefoxExtensions {
  #win;

  constructor(win) { this.#win = win; }

  // Those allowed in this window, in the order of their names.
  list() {
    const win = this.#win;
    const tab = win.gBrowser.selectedTab;
    return (win.gUnifiedExtensions?.getActivePolicies() ?? []).map(({ id, name, extension }) => {
      const action = actionOf(win, id)?.action ?? null;
      const now = action?.getContextData(tab);
      return {
        id, name,
        icon: this.#icon(extension, now?.icon),
        badge: now?.badgeText ? String(now.badgeText) : '',
        enabled: !action || action.isShownForTab(tab),
        hasOptions: !!extension.optionsPageProperties,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  run(id, anchor) {
    if (actionOf(this.#win, id)) return openAction(this.#win, id, anchor);
    // Without a button there is nothing to press: its own page says what it does.
    this.#win.BrowserAddonUI?.openAddonsMgr(`addons://detail/${encodeURIComponent(id)}`);
    return 'ran';
  }

  options(id) {
    const extension = this.#win.WebExtensionPolicy?.getByID(id)?.extension;
    if (extension) parent(this.#win).apiManager.global.openOptionsPage(extension).catch(() => {});
  }

  #icon(extension, own) {
    try {
      const { IconDetails } = parent(this.#win);
      return IconDetails.getPreferredIcon(own ?? extension.manifest.icons ?? {}, extension, SIZE).icon ?? '';
    } catch { return ''; }
  }
}
