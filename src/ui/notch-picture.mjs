// The picture on the Notch page (issue #148): the window with the notch on its edge, as it is set
// now. Dragging the notch there puts the real one in the same place, up and down, in from the edge
// and over to the other side, with lines over the picture and the window meanwhile. The arrow keys
// do the same. Until somebody moved it, a hand shows that it can be (issue #353).

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { clockPart } from './clock-face.mjs';
import { GuideLines } from './guide-lines.mjs';
import { PLACE, draggedTo } from '../core/notch-place.mjs';

const KEYS = { ArrowUp: [-2, 0], ArrowDown: [2, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
// What a drag sets.
const PLACED = ['notch.place', 'notch.gap', 'sidebar.side'];
// How long the lines stay after a key, and the hand where nothing moves.
const KEY_LINES_MS = 1200;
const STILL_HAND_MS = 2400;

// Nine past ten, the way clocks are shown.
const TEN_PAST = { hour: '10', minute: '09', turns: { hour: 304.5, minute: 54 } };

// The notch about half its size, for a picture of it, and how to show it as it is set.
export const notchShape = (attributes = {}) => h('span', { ...attributes, class: 'vt-st-notch' },
  h('span', { class: 'vt-st-notch-pins' }, h('span'), h('span')),
  h('span', { class: 'vt-st-notch-clock' }));

export function showNotch(notch, get) {
  notch.style.top = `${get('notch.place')}%`;
  notch.dataset.size = get('sidebar.notchSize');
  notch.firstElementChild.hidden = !get('notch.pins');
  const clock = notch.children[1], face = get('notch.clockFace');
  clock.hidden = !get('notch.clock');
  if (clock.dataset.face !== face) { clock.dataset.face = face; clock.replaceChildren(clockPart({ ...TEN_PAST, face })); }
}

// The page beside it, as a few lines.
export function edgePage() {
  const line = cls => h('span', { class: `vt-st-pv-text ${cls}` });
  return h('span', { class: 'vt-st-edge-page', 'aria-hidden': 'true' }, line('vt-st-edge-head'), line(''), line(''), line('vt-st-pv-short'));
}

// root: what the lines over the window go into.
export function notchPicture(settings, motion, root) {
  const place = () => settings.get('notch.place'), gap = () => settings.get('notch.gap');
  const right = () => settings.get('sidebar.side') === 'right';
  const put = next => { settings.set('notch.place', next.place); settings.set('notch.gap', next.gap); };
  const isMoved = () => PLACED.some(key => !settings.isDefault(key));

  // ---- Lines, in the picture and over the window
  const guides = [new GuideLines(), new GuideLines()];
  let linesTimer = 0;
  const lines = (on, forMs = 0) => {
    clearTimeout(linesTimer);
    if (on && !guides[1].el.isConnected) { root.append(guides[1].el); void guides[1].el.offsetWidth; }   // so that it fades in
    for (const guide of guides) guide.show(on);
    if (on && forMs) linesTimer = setTimeout(() => lines(false), forMs);
    if (!on) linesTimer = setTimeout(() => guides[1].el.remove(), 400);
  };

  // ---- The hand that shows it
  let handTimer = 0;
  const hand = h('span', { class: 'vt-st-hand', 'aria-hidden': 'true' }, icon('hand'));
  const showHand = on => {
    clearTimeout(handTimer);
    notch.toggleAttribute('data-shown', on);
    if (on) handTimer = setTimeout(() => showHand(false), STILL_HAND_MS);
  };

  const drag = e => {
    if (e.button !== 0) return;
    showHand(false);
    lines(true);
    const box = picture.getBoundingClientRect(), own = notch.getBoundingClientRect();
    const held = { x: e.clientX - own.left - own.width / 2, y: e.clientY - own.top - own.height / 2 };
    notch.setPointerCapture(e.pointerId);
    const move = m => {
      const x = m.clientX - held.x - box.left, toRight = x > box.width / 2;
      if (toRight !== right()) settings.set('sidebar.side', toRight ? 'right' : 'left');
      put(draggedTo({ y: (m.clientY - held.y - box.top) / box.height, gap: (toRight ? box.width - x : x) - own.width / 2 }));
    };
    const heard = [['pointermove', move], ['pointerup', done], ['pointercancel', done]];
    function done() {
      for (const [type, fn] of heard) notch.removeEventListener(type, fn);
      lines(false);
    }
    for (const [type, fn] of heard) notch.addEventListener(type, fn);
  };

  const notch = notchShape({
    role: 'slider', tabindex: '0', 'aria-label': 'Place of the notch', 'aria-orientation': 'vertical',
    'aria-valuemin': PLACE.min, 'aria-valuemax': PLACE.max,
    onkeydown: e => {
      const by = KEYS[e.key];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      // From the middle a step has to get past what a drag snaps to.
      const step = place() === PLACE.middle ? by[0] * 2 : by[0];
      put(draggedTo({ y: (place() + step) / 100, gap: gap() + (right() ? -by[1] : by[1]) }));
      showHand(false);
      lines(true, KEY_LINES_MS);
    },
    onpointerdown: drag,
  });
  notch.append(hand);
  const back = h('button', { class: 'vt-st-btn', type: 'button', text: 'Put it back', onclick: () => { for (const key of PLACED) settings.reset(key); } });
  const picture = h('div', { class: 'vt-st-edge' }, edgePage(), guides[0].el, notch);

  const update = () => {
    showNotch(notch, key => settings.get(key));
    picture.toggleAttribute('data-right', right());
    for (const guide of guides) guide.set({ place: place(), gap: gap(), right: right() });
    back.hidden = !isMoved();
    notch.setAttribute('aria-valuenow', place());
    notch.setAttribute('aria-valuetext', `${place()} percent down the edge, ${gap()} pixels in`);
  };
  update();

  // Each time the picture comes into sight, until it was used once.
  const seen = new IntersectionObserver(([entry]) => { showHand(entry.isIntersecting && !isMoved()); }, { threshold: 0.9 });
  seen.observe(picture);

  const el = h('div', { class: 'vt-st-edgerow', 'data-search': 'notch place position edge distance drag move side' }, picture,
    h('div', { class: 'vt-st-edgefoot' }, h('p', { class: 'vt-st-help', text: 'Drag it up, down or to the other side.' }), back));
  return { el, update, keys: ['notch.place', 'notch.gap', 'notch.pins', 'notch.clock', 'notch.clockFace', 'sidebar.notchSize', 'sidebar.side'] };
}
