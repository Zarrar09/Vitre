// Firefox's own menu bar, File to Help. Alt is the key most of Vitre's shortcuts begin with, so
// neither Alt alone (engine/prefs/vitre.js) nor Alt with a letter brings the bar in over the page:
// Alt+S is the split window's, and not the History menu's. F10 does (issue #201).
export async function quietMenuBar(win) {
  const doc = win.document;
  await doc.l10n?.ready;   // the letters come with the names
  for (const menu of doc.querySelectorAll('#main-menubar > menu')) menu.removeAttribute('accesskey');
}
