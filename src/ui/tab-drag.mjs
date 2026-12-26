// Dragging a tab in the sidebar, and those picked with it (issue #220). The one that is held is
// lifted and follows the pointer, and the others make room for it, or a line shows where it will
// land. Near the top or bottom of a long list the list scrolls, and Escape puts everything back.

import { swallowClick } from './dom.mjs';
import { HeldRow } from './held-row.mjs';

const START_PX = 5;      // less than this is a press that trembled
const LIFT = '1.035';    // how much larger the held one is, as .vt-lifted in sidebar.css

export class TabDrag {
  #area; #glide; #motion; #hooks;

  // area: the sidebar. glide: the RowGlide of the rows, which takes them from where they are let go
  // to their places.
  // hooks: {
  //   along(id): the rows that go with this one, itself among them, in order
  //   target(x, y, { row, rows }): where they would land, or null; with a place when it is elsewhere
  //   show(target, { row, rows }), scrollNear(y): whether the list moved
  //   drop(row, rows, target), end(): either way it is over
  // }
  constructor({ area, glide, motion, hooks }) {
    this.#area = area;
    this.#glide = glide;
    this.#motion = motion;
    this.#hooks = hooks;
  }

  // From the press on a row. It is a drag once the pointer has gone far enough.
  start(e, row) {
    const win = this.#area.ownerDocument.defaultView, hooks = this.#hooks;
    const startX = e.clientX, startY = e.clientY;
    let drag = null, x = startX, y = startY, frame = 0;

    const position = () => {
      drag.held.move(x - startX, y - startY);
      drag.target = hooks.target(x, y, { row, rows: drag.rows });
      hooks.show(drag.target, { row, rows: drag.rows });
    };
    // Scrolls while the pointer rests near an edge, faster the closer it gets.
    const autoScroll = () => {
      frame = 0;
      if (!drag || drag.target?.place || !hooks.scrollNear(y)) return;
      position();
      frame = win.requestAnimationFrame(autoScroll);
    };
    const begin = pointerId => {
      const rows = hooks.along(row.dataset.id), lifted = this.#motion.effective === 'full';
      drag = { rows, lifted, target: null, held: new HeldRow(row, { area: this.#area, lifted, count: rows.length }) };
      for (const other of rows) if (other !== row) other.classList.add('vt-dragging-along');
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
      const { rows, target, held, lifted } = drag;
      drag = null;
      held.settle();
      this.#glide.hold();       // from where everything is seen now
      held.letGo();
      for (const other of rows) other.classList.remove('vt-dragging-along');
      this.#area.classList.remove('vt-drag-active');
      hooks.end();
      if (drop && target) hooks.drop(row, rows, target);
      if (lifted) this.#land(row);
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

  // It is put down over the others while it slides to its place.
  #land(row) {
    row.classList.add('vt-landing');
    this.#motion.animate(row, [{ scale: LIFT }, { scale: '1' }], { spring: 'pop' }).then(() => row.classList.remove('vt-landing'));
  }
}
