// uBlock Origin on the sidebar's shield (issue #106). Its toolbar button stays in Firefox's
// toolbar, out of sight (firefox.css), and Firefox keeps the button's badge current for the
// selected tab: the count of what uBlock Origin blocked on the page. The shield mirrors that
// badge, and opens uBlock Origin's own panel from itself, as a click on the button would.

export const BLOCKER_ID = 'uBlock0@raymondhill.net';

// Firefox's widget id for an extension's toolbar button (makeWidgetId in ExtensionCommon).
export const actionWidgetId = id => `${id.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}-browser-action`;

// sidebar: has setBlocked(state). Returns { open(anchor), dispose() }.
export function wireBlocker({ win, sidebar, ChromeUtils, id = BLOCKER_ID }) {
  const doc = win.document;
  const widgetId = actionWidgetId(id);
  let watched = null;
  const observer = new win.MutationObserver(() => sync());
  const sync = () => {
    const button = doc.getElementById(widgetId)?.querySelector('.unified-extensions-item-action-button') ?? null;
    if (button !== watched) {
      observer.disconnect();
      watched = button;
      if (button) observer.observe(button, { attributes: true, attributeFilter: ['badge', 'disabled'] });
    }
    sidebar.setBlocked(button && !button.disabled ? { count: button.getAttribute('badge') ?? '' } : null);
  };
  // The button comes and goes with the add-on: installed, turned off, removed. Firefox tells
  // before the button is in or out of the document, so look once it has settled.
  let soon = 0;
  const later = () => { win.clearTimeout(soon); soon = win.setTimeout(sync, 0); };
  const listener = {
    onWidgetAfterCreation: wid => { if (wid === widgetId) later(); },
    onWidgetAfterDOMChange: node => { if (node?.id === widgetId) later(); },
    onWidgetDestroyed: wid => { if (wid === widgetId) later(); },
    onWidgetInstanceRemoved: wid => { if (wid === widgetId) later(); },
  };
  win.CustomizableUI?.addListener(listener);
  sync();

  const open = anchor => {
    const extension = win.WebExtensionPolicy?.getByID(id)?.extension;
    if (!extension || !anchor) return false;
    const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs');
    const action = ExtensionParent.apiManager.global.browserActionFor?.(extension);
    if (!action?.viewId || !win.PanelUI) return false;
    // What the button's own click sets before its view shows (onBeforeCommand in
    // ext-browserAction.js); the view then loads the popup for the selected tab.
    action.lastClickInfo = { button: 0, modifiers: [] };
    action.openPopupWithoutUserInteraction = false;
    win.PanelUI.showSubView(action.viewId, anchor);
    return true;
  };

  return {
    open,
    dispose() {
      win.CustomizableUI?.removeListener(listener);
      win.clearTimeout(soon);
      observer.disconnect();
    },
  };
}
