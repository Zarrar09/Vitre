// Firefox's own menus open like Vitre's (issue #314): a short fade, growing out of the pointer, or
// out of the row or field they belong to. A menu is a small window that Firefox shows and places as
// before, and it can be used from the first frame: only what is drawn in it moves.

const OPENING = [{ opacity: 0, scale: 0.9 }, { opacity: 1, offset: 0.4 }, { scale: 1 }];

const within = (value, max) => Math.min(Math.max(value, 0), max);

// The point of a box that lies nearest to what it comes from, measured from the box's corner: the
// corner at the pointer, the side towards a row, the edge along a field.
export const nearestIn = (box, { x, y }) => ({ x: within(x - box.x, box.width), y: within(y - box.y, box.height) });

export class MenuMotion {
  #win; #motion;

  constructor({ win, motion }) {
    this.#win = win;
    this.#motion = motion;
    win.document.addEventListener('popupshowing', this.#open);
  }

  #open = e => {
    const menu = e.target, drawn = menu.localName === 'menupopup' && !e.defaultPrevented && menu.scrollBox;
    if (!drawn || !this.#motion.play(drawn, OPENING, { spring: 'snappy' })) return;
    const from = this.#originOf(menu, e);
    // Where the menu fits is known once it is there, a frame later.
    menu.addEventListener('popupshown', () => {
      const box = menu.getBoundingClientRect(), width = drawn.offsetWidth, height = drawn.offsetHeight;
      const { x, y } = nearestIn({ x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height }, from);
      drawn.style.transformOrigin = `${Math.round(x)}px ${Math.round(y)}px`;
    }, { once: true });
  };

  // The middle of the row or the field a menu hangs on, or else the point that was pressed, which
  // only the event that asked for the menu knows.
  #originOf(menu, { triggerEvent }) {
    const holder = menu.parentNode?.localName === 'menu' ? menu.parentNode : menu.anchorNode;
    const box = holder?.getBoundingClientRect();
    if (box?.width) return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (!triggerEvent) return { x: 0, y: 0 };
    return { x: triggerEvent.screenX - this.#win.mozInnerScreenX, y: triggerEvent.screenY - this.#win.mozInnerScreenY };
  }

  dispose() { this.#win.document.removeEventListener('popupshowing', this.#open); }
}
