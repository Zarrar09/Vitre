// Carrying a tab in the notch's open column (issues #115 and #316). Among the pinned tabs the
// others make room for it, and it goes where it is let go: a pinned one to that place, a playing
// one is pinned there. A pinned tab let go below them, or off the notch, comes off.

import { h, swallowClick } from './dom.mjs';
import { roomInColumn } from '../core/row-room.mjs';

const SLOP = 6;     // pixels before a press is a drag
const BESIDE = 24;  // this far beside the notch still counts as on it
const HALF = 17;    // of the icon under the pointer

const middleOf = el => el.offsetTop + el.offsetHeight / 2;

// press: the pointerdown on item, a tab in the column. body(): the column as it is now, for it is
// drawn anew when a tab changes. onLift(): the tab left its place. onDrop(place): it was let go,
// before the pinned tab place.before (null: after the last), or with null not among them.
export function carryTab({ press, item, notch, body, motion, onLift, onDrop }) {
  const doc = notch.ownerDocument, id = item.dataset.tab;
  let ghost = null;

  const held = () => [...body().children].find(el => el.dataset.tab === id && el.dataset.act !== 'pin');
  // A point of the window in the column's own pixels, which are smaller where it had to shrink.
  const inColumn = ({ clientX, clientY }) => {
    const box = body().getBoundingClientRect(), scale = box.height / body().offsetHeight || 1;
    return { x: (clientX - box.left) / scale, y: (clientY - box.top) / scale };
  };

  const placeUnder = e => {
    const box = notch.getBoundingClientRect(), { y } = inColumn(e);
    const end = body().querySelector('.vt-island-new');
    if (!end || e.clientX > box.right + BESIDE || e.clientX < box.left - BESIDE || y >= middleOf(end)) return null;
    const pins = [...body().querySelectorAll('.vt-island-tab')].filter(el => el.dataset.tab !== id);
    const next = pins.findIndex(el => y < middleOf(el));
    return { index: next < 0 ? pins.length : next, before: pins[next]?.dataset.tab ?? null };
  };

  const makeRoom = place => {
    const things = [...body().children], at = things.indexOf(held());
    if (at < 0) return;
    const ways = place ? roomInColumn(things.map(el => ({ y: el.offsetTop, height: el.offsetHeight })), at, place.index) : [];
    body().classList.toggle('vt-parting', motion.effective === 'full');
    things.forEach((el, i) => { el.style.translate = ways[i] ? `0px ${ways[i]}px` : ''; });
  };

  const lift = pointerId => {
    onLift();
    ghost = h('span', { class: 'vt-island-ghost', 'aria-hidden': 'true' }, item.querySelector('.vt-tile')?.cloneNode(true));
    notch.after(ghost);
    // The column stays open while the tab is carried, even past its edge.
    try { notch.setPointerCapture(pointerId); } catch { /* the pointer is gone */ }
  };

  const move = e => {
    if (!ghost) {
      if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < SLOP) return;
      lift(e.pointerId);
    }
    const place = placeUnder(e), el = held();
    ghost.style.translate = `${e.clientX - HALF}px ${e.clientY - HALF}px`;
    ghost.toggleAttribute('data-off', !place && !!el?.matches('.vt-island-tab'));
    el?.classList.add('vt-island-lifted');
    makeRoom(place);
  };

  // From where they are now, everything goes to its place: with the column when it is drawn anew
  // for a new order, or else here.
  const settle = () => {
    for (const el of body().children) {
      const from = el.style.translate;
      if (!from) continue;
      el.style.translate = '';
      motion.animate(el, [{ translate: from }, { translate: '0px 0px' }], { spring: 'island' });
    }
  };

  const finish = e => {
    doc.removeEventListener('pointermove', move, true);
    for (const type of ['pointerup', 'pointercancel']) doc.removeEventListener(type, finish, true);
    if (!ghost) return;
    const el = held(), place = e.type === 'pointerup' ? placeUnder(e) : null, { x, y } = inColumn(e);
    ghost.remove();
    swallowClick(notch);
    body().classList.remove('vt-parting');
    if (el) {
      el.classList.remove('vt-island-lifted');
      el.style.translate = `${x - el.offsetLeft - el.offsetWidth / 2}px ${y - middleOf(el)}px`;
    }
    if (e.type === 'pointerup') onDrop(place);
    doc.defaultView.requestAnimationFrame(settle);
  };

  doc.addEventListener('pointermove', move, true);
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, finish, true);
}
