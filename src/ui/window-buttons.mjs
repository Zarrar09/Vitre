// Vitre's own minimize, maximize and close, and its back, forward and reload, for wherever they
// show: the sidebar and the top bar. Each follows the host and returns { el, off }.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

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

// nav: the host's NavHost. cls: the class of each button.
export function pageButtons(nav, cls) {
  const back = button(cls, 'back', 'Back', () => nav.back()), forward = button(cls, 'forward', 'Forward', () => nav.forward());
  const sync = () => {
    const { canGoBack, canGoForward } = nav.state();
    back.disabled = !canGoBack;
    forward.disabled = !canGoForward;
  };
  sync();
  return { el: h('div', { class: 'vt-pagebtns' }, back, forward, button(cls, 'reload', 'Reload', () => nav.reload())), off: nav.on('change', sync) };
}
