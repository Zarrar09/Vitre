// Where a window can go on the screens there are.

// The top left corner for a window as large as win that is let go at a point on the screen, so
// that all of it is on the screen the point is on. Both are in the pixels of win.
export function cornerOnScreen(win, { x, y }) {
  const { Cc, Ci } = win;
  const toDesktop = win.devicePixelRatio / win.desktopToDeviceScale;
  const screen = Cc['@mozilla.org/gfx/screenmanager;1'].getService(Ci.nsIScreenManager).screenForRect(x * toDesktop, y * toDesktop, 1, 1);
  const [left, top, width, height] = [{}, {}, {}, {}];
  screen.GetAvailRectDisplayPix(left, top, width, height);
  const within = (at, size, start, room) => Math.round(Math.max(start.value, Math.min(at * toDesktop, start.value + room.value - size * toDesktop)) / toDesktop);
  return { x: within(x, win.outerWidth, left, width), y: within(y, win.outerHeight, top, height) };
}
