// A number on a small wheel, as in a phone's timer (issue #166): turned with the mouse wheel, by
// dragging, with the arrow keys, or typed. A few of them side by side pick a time.
// The strip of numbers is moved with a transform, so turning it is the compositor's work.

import { h } from './dom.mjs';

const ROW = 40;             // pixels; .vt-wheel in notch-cards.css has the same
const DRAG_START = 4;       // pixels before a press is a turn and not a click
const FLING_MS = 140;       // how far a wheel let go in motion runs on
const TYPE_MS = 1200;       // digits closer together than this make one number
const PIXELS_A_STEP = 28;   // of a touchpad's scrolling

// Typing `digit` after `typed`: the two digits together where that is a number the wheel has, or
// the new one alone.
export function typeDigit(typed, digit, max) {
  const both = Number(`${typed}${digit}`);
  return typed !== '' && both <= max ? both : Number(digit);
}

// label: for screen readers and the title; unit: the letters beside the number; onchange(value).
// Returns { el, value } where value can be set.
export function wheelPicker({ label, unit, max, value = 0, onchange = () => {} }) {
  const strip = h('div', { class: 'vt-wheel-strip' }, ...Array.from({ length: max + 1 }, (_, n) => h('span', { text: String(n).padStart(2, '0') })));
  const el = h('div', { class: 'vt-wheel', role: 'spinbutton', tabindex: '0', title: label, 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(max) },
    strip, h('span', { class: 'vt-wheel-unit', 'aria-hidden': 'true', text: unit }));
  let now = 0;
  const clamp = n => Math.min(max, Math.max(0, n));
  const place = at => { strip.style.transform = `translateY(${-at * ROW}px)`; };
  const show = n => {
    strip.children[now]?.classList.remove('vt-on');
    now = n;
    strip.children[now].classList.add('vt-on');
    el.setAttribute('aria-valuenow', String(now));
  };
  const turn = n => {
    const to = clamp(Math.round(n));
    place(to);
    if (to === now) return;
    show(to);
    onchange(to);
  };

  let scrolled = 0;
  el.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.deltaMode) { turn(now + Math.sign(e.deltaY)); return; }
    scrolled += e.deltaY;
    const steps = Math.trunc(scrolled / PIXELS_A_STEP);
    if (steps) { scrolled -= steps * PIXELS_A_STEP; turn(now + steps); }
  }, { passive: false });

  let drag = null;
  el.addEventListener('pointerdown', e => {
    if (e.button) return;
    el.setPointerCapture?.(e.pointerId);
    drag = { y: e.clientY, from: now, moved: false, lastY: e.clientY, lastT: e.timeStamp, speed: 0 };
  });
  el.addEventListener('pointermove', e => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < DRAG_START) return;
    drag.moved = true;
    el.classList.add('vt-turning');
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) drag.speed = (e.clientY - drag.lastY) / dt;
    drag.lastY = e.clientY;
    drag.lastT = e.timeStamp;
    const at = clamp(drag.from - dy / ROW);
    place(at);
    const n = Math.round(at);
    if (n !== now) { show(n); onchange(n); }
    drag.at = at;
  });
  const drop = e => {
    if (!drag) return;
    const was = drag;
    drag = null;
    el.classList.remove('vt-turning');
    if (was.moved) turn(was.at - (was.speed * FLING_MS) / ROW);
    // A click on the number above or below brings it in.
    else if (e.type === 'pointerup') { const box = el.getBoundingClientRect(); turn(now + Math.round((e.clientY - box.top - box.height / 2) / ROW)); }
  };
  el.addEventListener('pointerup', drop);
  el.addEventListener('pointercancel', drop);

  let typed = '', typedAt = 0;
  const KEYS = { ArrowUp: () => now + 1, ArrowDown: () => now - 1, PageUp: () => now + 10, PageDown: () => now - 10, Home: () => 0, End: () => max };
  el.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (/^\d$/.test(e.key)) {
      const n = typeDigit(e.timeStamp - typedAt < TYPE_MS ? typed : '', e.key, max);
      typed = String(n);
      typedAt = e.timeStamp;
      turn(n);
    } else if (KEYS[e.key]) turn(KEYS[e.key]());
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const all = [...el.parentElement.querySelectorAll('.vt-wheel')];
      all[all.indexOf(el) + (e.key === 'ArrowLeft' ? -1 : 1)]?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });

  show(clamp(value));
  place(now);
  return { el, get value() { return now; }, set value(n) { show(clamp(n)); place(now); } };
}
