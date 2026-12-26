// A tab let go well outside the window gets a window of its own there (issue #211). One of the
// places a tab can be dragged to, like the tiles (tile-drop.mjs).

const FAR_PX = 60;       // closer than this, it was only a drag that ran over the edge

export class WindowDrop {
  #win; #model; #tabs;

  constructor({ win, model, tabs }) {
    this.#win = win;
    this.#model = model;
    this.#tabs = tabs;
  }

  // Where on the screen the new window goes, or null: too near, or the tab is all there is here.
  target(x, y, tab) {
    const { innerWidth, innerHeight, mozInnerScreenX = 0, mozInnerScreenY = 0 } = this.#win;
    const outside = Math.max(-x, x - innerWidth, -y, y - innerHeight);
    if (outside < FAR_PX || !tab || !this.#model.othersThan(tab.id).length) return null;
    return { at: { x: mozInnerScreenX + x, y: mozInnerScreenY + y } };
  }

  // The tab itself has left the list with the pointer, which says enough.
  showTarget() {}
  clearTarget() {}

  take(tab, { at }) { this.#tabs.moveToWindow(tab.id, at); }
}
