// Firefox's own ways to its history and downloads, such as Ctrl+Shift+H, its menus and the panel
// of a finished download, lead to Vitre's library (issue #158) and not to a window of its own.
// What else that window holds stays with Firefox.
export function wireLibrary(win, { history, downloads }) {
  const { PlacesCommandHook, BrowserCommands } = win;
  if (!PlacesCommandHook || !BrowserCommands) return;
  const open = { History: history, Downloads: downloads };
  const organizer = PlacesCommandHook.showPlacesOrganizer;
  PlacesCommandHook.showPlacesOrganizer = function (item, ...rest) {
    return open[item] ? open[item]() : organizer.call(this, item, ...rest);
  };
  BrowserCommands.downloadsUI = downloads;   // a private window does not go through the above
}
