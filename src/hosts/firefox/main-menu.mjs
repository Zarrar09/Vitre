// What of Firefox's the menu at the foot of the sidebar has: the everyday things that Firefox keeps
// behind its own menu button, which Vitre does not show. By group, as sidebar.mjs puts them.

export function mainMenu(win) {
  const doc = win.document;
  // How Firefox writes the shortcut of one of its keys here, or ''.
  const keys = id => { const key = doc.getElementById(id); return key ? win.ShortcutUtils.prettifyShortcut(key) : ''; };
  const command = id => () => doc.getElementById(id).doCommand();
  const noPrivate = !win.PrivateBrowsingUtils.enabled;
  const store = win.SessionStore, lastTime = store?.canRestoreLastSession && !win.PrivateBrowsingUtils.isWindowPrivate(win);

  return {
    open: [
      { label: 'New window', keys: keys('key_newNavigator'), run: command('cmd_newNavigator') },
      noPrivate ? null : { label: 'New private window', keys: keys('key_privatebrowsing'), run: command('Tools:PrivateBrowsing') },
      { label: 'Reopen closed tab', keys: keys('key_restoreLastClosedTabOrWindowOrSession'),
        disabled: !store?.getClosedTabCountForWindow(win), run: () => win.SessionWindowUI.undoCloseTab(win) },
      lastTime && { label: 'Open the tabs from last time', run: () => store.restoreLastSession() },
    ],
    places: [{ label: 'Passwords', run: () => win.LoginHelper.openPasswordManager(win, { entryPoint: 'Mainmenu' }) }],
    page: [{ label: 'Print\u2026', keys: keys('printKb'), run: command('cmd_print') }],
  };
}
