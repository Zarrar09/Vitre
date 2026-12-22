// Carrying a tab in the notch's open column (issue #115). Letting a playing tab go above the
// middle of what comes after the pinned ones pins it; a pinned tab let go below that, or off the
// notch, comes off.

import { h, swallowClick } from './dom.mjs';

const SLOP = 6;     // pixels before a press is a drag
const BESIDE = 24;  // this far beside the notch still counts as on it
const HALF = 17;    // of the icon under the pointer

// press: the pointerdown on item, a tab in the column. pinsEnd(): the element the pinned tabs
// end at. onLift(): it left its place. onDrop(pinned): it was let go, among the pinned ones or not.
export function carryTab({ press, item, notch, pinsEnd, onLift, onDrop }) {
  const doc = notch.ownerDocument;
  let ghost = null;

  const amongPins = ({ clientX: x, clientY: y }) => {
    const box = notch.getBoundingClientRect();
    if (x > box.right + BESIDE || x < box.left - BESIDE) return false;
    const end = pinsEnd()?.getBoundingClientRect();
    return y < (end ? end.top + end.height / 2 : box.top);
  };

  const lift = pointerId => {
    onLift();
    ghost = h('span', { class: 'vt-island-ghost', 'aria-hidden': 'true' }, item.querySelector('.vt-tile')?.cloneNode(true));
    notch.after(ghost);
    item.classList.add('vt-island-lifted');
    // The column stays open while the tab is carried, even past its edge.
    try { notch.setPointerCapture(pointerId); } catch { /* the pointer is gone */ }
  };

  const move = e => {
    if (!ghost) {
      if (Math.abs(e.clientY - press.clientY) < SLOP) return;
      lift(e.pointerId);
    }
    ghost.style.translate = `${e.clientX - HALF}px ${e.clientY - HALF}px`;
    notch.toggleAttribute('data-drop-pin', amongPins(e));
  };

  const finish = e => {
    doc.removeEventListener('pointermove', move, true);
    for (const type of ['pointerup', 'pointercancel']) doc.removeEventListener(type, finish, true);
    if (!ghost) return;
    ghost.remove();
    item.classList.remove('vt-island-lifted');
    notch.removeAttribute('data-drop-pin');
    swallowClick(notch);
    if (e.type === 'pointerup') onDrop(amongPins(e));
  };

  doc.addEventListener('pointermove', move, true);
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, finish, true);
}
