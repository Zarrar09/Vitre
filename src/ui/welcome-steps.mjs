// What the welcome goes through (welcome.mjs), one after the other. A step: { title, about, make() },
// where make gives { el, enter() }, and enter gives a function for when the step is left.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { presetTiles } from './preset-tiles.mjs';
import { segments, settingControl } from './setting-controls.mjs';
import { startRows } from './start-rows.mjs';
import { welcomeMoves } from './welcome-moves.mjs';

// parts: { root, settings, platform, startup, importFromBrowser, addressBar, cheer() }, the last
// for when every move was made; see start-rows.mjs and welcome-moves.mjs for the others.
export const welcomeSteps = parts => [lookStep(parts), startStep(parts), movesStep(parts)].filter(Boolean);

// The window behind the welcome changes with every press.
function lookStep({ root, settings }) {
  return {
    title: 'Make it yours', about: 'Pick a look. Everything can be changed later in settings.',
    make() {
      const presets = presetTiles(settings, () => root.getAttribute('data-vt-bg'));
      const accent = settingControl(settings, 'appearance.accent', 'vt-wl-accent');
      const sidebar = segments({ id: 'vt-wl-sidebar', label: 'Tabs at the side', choices: [[true, 'Tuck away'], [false, 'Stay']], pick: hides => settings.set('sidebar.autoHide', hides) });
      const update = () => {
        presets.update();
        accent.update(settings.get('appearance.accent'));
        sidebar.update(settings.get('sidebar.autoHide'));
      };
      return {
        el: h('div', { class: 'vt-wl-look' },
          h('div', { class: 'vt-st-presets', role: 'group', 'aria-label': 'Look' }, ...presets.els),
          h('div', { role: 'group', 'aria-label': 'Accent colour' }, accent.el),
          h('div', { class: 'vt-wl-choice' }, h('span', { text: 'Tabs at the side' }), sidebar.el)),
        enter() { update(); return settings.on('*', update); },
      };
    },
  };
}

function startStep({ root, startup, importFromBrowser }) {
  if (!startup && !importFromBrowser) return null;
  return {
    title: 'Bring your things', about: 'Each is up to you, and happens only when you press it.',
    make() {
      const { els, refresh } = startRows({ startup, importFromBrowser });
      const win = root.ownerDocument.defaultView;
      return {
        el: h('div', { class: 'vt-st-group' }, ...els),
        // Coming back from the system's settings, the default browser may be another one.
        enter() { refresh(); win.addEventListener('focus', refresh); return () => win.removeEventListener('focus', refresh); },
      };
    },
  };
}

function movesStep(parts) {
  const made = new Set();      // the titles of those done, kept when going back a step
  return {
    title: 'Three moves', about: 'Try them now. This card stays while you do.',
    make() {
      const el = h('div', { class: 'vt-st-group' });
      return {
        el,
        enter() {
          // As the settings are now: the step before may have changed what a move is.
          const moves = welcomeMoves(parts), stops = [];
          el.replaceChildren(...moves.map(move => {
            const tick = h('span', { class: 'vt-st-done vt-wl-tick', role: 'img', 'aria-label': 'Done' }, icon('check'));
            const row = h('div', { class: 'vt-st-row' },
              h('span', { class: 'vt-st-rowicon', 'aria-hidden': 'true' }, icon(move.icon)),
              h('div', { class: 'vt-st-text' }, h('div', { class: 'vt-st-label', text: move.title }), h('div', { class: 'vt-st-help', text: move.about }),
                h('div', { class: 'vt-wl-keys' }, ...move.keys.map(text => h('kbd', { text })))), tick);
            const show = () => { tick.toggleAttribute('data-on', made.has(move.title)); tick.setAttribute('aria-hidden', String(!made.has(move.title))); };
            show();
            stops.push(move.watch(() => {
              if (made.has(move.title)) return;
              made.add(move.title);
              show();
              if (moves.every(m => made.has(m.title))) parts.cheer?.();
            }));
            return row;
          }));
          return () => { for (const stop of stops) stop(); };
        },
      };
    },
  };
}
