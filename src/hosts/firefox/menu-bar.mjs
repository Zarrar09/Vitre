// Firefox's own menu bar, File to Help. Alt is the key most of Vitre's shortcuts begin with, so
// neither Alt alone (engine/prefs/vitre.js) nor Alt with a letter brings the bar in over the page:
// Alt+S is the split window's, and not the History menu's. F10 does (issue #201). Its entries for
// Mozilla's help, feedback and services are left out in firefox.css (issue #214).
// about(): shows what this browser is, in place of Firefox's window for that.
export async function quietMenuBar(win, { about }) {
  win.openAboutDialog = about;
  const doc = win.document;
  noQuickRestart(win);
  await doc.l10n?.ready;   // the letters come with the names
  for (const menu of doc.querySelectorAll('#main-menubar > menu')) menu.removeAttribute('accesskey');
}

// Ctrl+Alt+R closes and opens a Firefox that Mozilla did not build, for those who work on it, and an
// entry of the File menu does so too. On Linux these are the keys of the reader (issue #441).
function noQuickRestart(win) {
  if (win.DevelopmentHelpers) win.DevelopmentHelpers.init = () => {};   // in case it is yet to come
  for (const id of ['key_quickRestart', 'menu_FileRestartItem', 'cmd_quickRestart']) win.document.getElementById(id)?.remove();
}
