// The picture on the Notch page (issue #148): the window's edge with the notch on it, as it is
// set now. Dragging the notch there puts the real one in the same place, along the edge and in
// from it, instead of two more sliders. The arrow keys do the same.

import { h } from './dom.mjs';
import { PLACE, draggedTo } from '../core/notch-place.mjs';

const KEYS = { ArrowUp: [-2, 0], ArrowDown: [2, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

export function notchPicture(settings) {
  const place = () => settings.get('notch.place'), gap = () => settings.get('notch.gap');
  const right = () => settings.get('sidebar.side') === 'right';
  const put = next => { settings.set('notch.place', next.place); settings.set('notch.gap', next.gap); };

  const clock = h('span', { class: 'vt-st-notch-clock' }, h('span', { text: '10' }), h('span', { text: '09' }));
  const notch = h('span', {
    class: 'vt-st-notch', role: 'slider', tabindex: '0', 'aria-label': 'Place of the notch', 'aria-orientation': 'vertical',
    'aria-valuemin': PLACE.min, 'aria-valuemax': PLACE.max,
    onkeydown: e => {
      const by = KEYS[e.key];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      // From the middle a step has to get past what a drag snaps to.
      const step = place() === PLACE.middle ? by[0] * 2 : by[0];
      put(draggedTo({ y: (place() + step) / 100, gap: gap() + (right() ? -by[1] : by[1]) }));
    },
    ondblclick: () => { for (const key of ['notch.place', 'notch.gap']) settings.reset(key); },
    onpointerdown: e => {
      if (e.button !== 0) return;
      const box = picture.getBoundingClientRect(), own = notch.getBoundingClientRect();
      const grip = e.clientY - own.top - own.height / 2, from = { x: e.clientX, gap: gap() };
      notch.setPointerCapture(e.pointerId);
      const move = m => put(draggedTo({
        y: (m.clientY - grip - box.top) / box.height,
        gap: from.gap + (right() ? from.x - m.clientX : m.clientX - from.x),
      }));
      const done = () => { for (const [type, fn] of [['pointermove', move], ['pointerup', done], ['pointercancel', done]]) notch.removeEventListener(type, fn); };
      for (const [type, fn] of [['pointermove', move], ['pointerup', done], ['pointercancel', done]]) notch.addEventListener(type, fn);
    },
  }, h('span', { class: 'vt-st-notch-lens' }), clock);
  const line = cls => h('span', { class: `vt-st-pv-text ${cls}` });
  const picture = h('div', { class: 'vt-st-edge' },
    h('span', { class: 'vt-st-edge-page', 'aria-hidden': 'true' }, line('vt-st-edge-head'), line(''), line(''), line('vt-st-pv-short')), notch);

  const update = () => {
    notch.style.top = `${place()}%`;
    notch.dataset.size = settings.get('sidebar.notchSize');
    clock.hidden = !settings.get('notch.clock');
    picture.toggleAttribute('data-right', right());
    notch.setAttribute('aria-valuenow', place());
    notch.setAttribute('aria-valuetext', `${place()} percent down the edge, ${gap()} pixels in`);
  };
  update();
  const el = h('div', { class: 'vt-st-edgerow', 'data-search': 'notch place position edge distance drag move' }, picture,
    h('p', { class: 'vt-st-help', text: 'Drag the notch along the edge, or away from it. Double-click it to put it back.' }));
  return { el, update, keys: ['notch.place', 'notch.gap', 'notch.clock', 'sidebar.notchSize', 'sidebar.side'] };
}
