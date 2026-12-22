// Dragging a tab in the sidebar, and those picked with it (issue #220). The rows stay in place
// meanwhile, a line shows where they will land, and the one that is held follows the pointer. Near
// the top or bottom of a long list the list scrolls, and Escape puts everything back.

import { flip, swallowClick } from './dom.mjs';

const START_PX = 5;      // less than this is a press that trembled

export class TabDrag {
  #area; #list; #motion; #hooks;

  // area: the sidebar. list: the rows that scroll, in the element that scrolls them.
  // hooks: {
  //   along(id): the rows that go with this one, itself among them, in order
  //   target(x, y, { row, rows }): where they would land, or null; with a place when it is elsewhere
  //   show(target), scrollNear(y): whether the list moved
  //   drop(row, rows, target), end(): either way it is over
  // }
  constructor({ area, list, motion, hooks }) {
    this.#area = area;
    this.#list = list;
    this.#motion = motion;
    this.#hooks = hooks;
  }

  // From the press on a row. It is a drag once the pointer has gone far enough.
  start(e, row) {
    const win = this.#area.ownerDocument.defaultView, hooks = this.#hooks;
    const scroller = this.#list.parentElement, inScroller = scroller.contains(row);
    const startX = e.clientX, startY = e.clientY, startScroll = scroller.scrollTop;
    let drag = null, x = startX, y = startY, frame = 0, maxDown = Infinity;

    const position = () => {
      const follow = inScroller ? startScroll - scroller.scrollTop : 0;
      // A row moved below the end of the list would make the list longer, and the auto
      // scroll would chase it forever. It may not go past the last row.
      const dy = Math.min(y - startY - follow, maxDown);
      row.style.transform = `translate(${x - startX}px, ${dy}px)`;
      drag.target = hooks.target(x, y, { row, rows: drag.rows });
      hooks.show(drag.target);
    };
    // Scrolls while the pointer rests near an edge, faster the closer it gets.
    const autoScroll = () => {
      frame = 0;
      if (!drag || drag.target?.place || !hooks.scrollNear(y)) return;
      position();
      frame = win.requestAnimationFrame(autoScroll);
    };
    const begin = pointerId => {
      drag = { rows: hooks.along(row.dataset.id), target: null };
      if (inScroller) maxDown = this.#list.offsetHeight - (row.offsetTop - this.#list.offsetTop) - row.offsetHeight;
      row.classList.add('vt-dragging');
      if (drag.rows.length > 1) row.dataset.along = drag.rows.length;
      for (const other of drag.rows) if (other !== row) other.classList.add('vt-dragging-along');
      this.#area.classList.add('vt-drag-active');
      // Keep receiving the pointer even outside the window, so a release there ends the drag.
      try { row.setPointerCapture(pointerId); } catch { /* not supported */ }
    };
    const move = ev => {
      x = ev.clientX; y = ev.clientY;
      if (!drag) {
        if (Math.hypot(x - startX, y - startY) < START_PX) return;
        begin(ev.pointerId);
      }
      position();
      if (!frame) frame = win.requestAnimationFrame(autoScroll);
    };
    const finish = (ev, { drop }) => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', cancel);
      win.removeEventListener('keydown', key, true);
      row.removeEventListener('lostpointercapture', cancel);
      win.cancelAnimationFrame(frame);
      frame = 0;
      if (!drag) return;
      ev?.preventDefault();
      const { rows, target } = drag;
      drag = null;
      row.classList.remove('vt-dragging');
      delete row.dataset.along;
      for (const other of rows) other.classList.remove('vt-dragging-along');
      this.#area.classList.remove('vt-drag-active');
      hooks.end();
      const settle = flip(row.parentElement, this.#motion, ':scope > .vt-dragging, :scope > [data-id]');
      row.style.transform = '';
      if (drop && target) hooks.drop(row, rows, target);
      settle();
      swallowClick(this.#area, { held: !ev });
    };
    const up = ev => finish(ev, { drop: true });
    const cancel = ev => finish(ev, { drop: false });
    const key = ev => {
      if (ev.key !== 'Escape' || !drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(null, { drop: false });
    };
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    win.addEventListener('pointercancel', cancel);
    win.addEventListener('keydown', key, true);
    row.addEventListener('lostpointercapture', cancel);
  }
}
