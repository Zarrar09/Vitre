// Vitre's own minimize, maximize and close, and its back, forward and reload, for wherever they
// show: the sidebar and the top bar. Each follows the host and returns { el, off }.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { listPagesFrom } from './page-list.mjs';

const button = (cls, glyph, label, run) => h('button', { class: cls, type: 'button', title: label, 'aria-label': label, onclick: run }, icon(glyph));

// window: the host's WindowHost.
export function windowButtons(window) {
  const make = (glyph, label, run, more = '') => button(`vt-winbtn${more}`, glyph, label, run);
  const maximize = make('maximize', 'Maximize', () => window.toggleMaximize());
  const sync = () => {
    const label = window.maximized ? 'Restore' : 'Maximize';
    if (maximize.title === label) return;
    maximize.title = label;
    maximize.setAttribute('aria-label', label);
    maximize.replaceChildren(icon(label.toLowerCase()));
  };
  sync();
  const el = h('div', { class: 'vt-winbtns' },
    make('minimize', 'Minimize', () => window.minimize()), maximize, make('close', 'Close window', () => window.close(), ' vt-winclose'));
  return { el, off: window.on('change', sync) };
}

// A button for a page, which the middle button of the mouse opens in a new tab. run(e) gets the
// click of either.
export function pageButton(cls, glyph, label, run) {
  const el = button(cls, glyph, label, run);
  el.addEventListener('auxclick', e => { if (e.button === 1) run(e); });
  return el;
}

// nav: the host's NavHost. cls: the class of each button. menu: opens a menu where they are, for
// the list of the tab's pages (page-list.mjs).
export function pageButtons(nav, cls, menu) {
  const back = pageButton(cls, 'back', 'Back', e => nav.back(e)), forward = pageButton(cls, 'forward', 'Forward', e => nav.forward(e));
  for (const el of [back, forward]) listPagesFrom(el, nav, menu);
  const sync = () => {
    const { canGoBack, canGoForward } = nav.state();
    back.disabled = !canGoBack;
    forward.disabled = !canGoForward;
  };
  sync();
  return { el: h('div', { class: 'vt-pagebtns' }, back, forward, pageButton(cls, 'reload', 'Reload', e => nav.reload(e))), off: nav.on('change', sync) };
}
