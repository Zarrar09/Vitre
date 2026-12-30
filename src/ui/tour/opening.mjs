// After the start: all that other browsers show goes into the notch, and the look is picked.

import { h } from '../dom.mjs';
import { backgroundTiles } from '../background-tiles.mjs';
import { presetTiles } from '../preset-tiles.mjs';
import { settingControl } from '../setting-controls.mjs';
import { Clutter } from './clutter.mjs';
import { notchBox } from './things.mjs';

export function hello(parts) {
  const { root, win, motion, tones } = parts, goal = () => notchBox(parts);
  let clutter = null;
  return {
    name: 'hello',
    enter() {
      clutter = new Clutter({ motion, goal, onPiece: () => tones.small() });
      root.querySelector(':scope > .vt-tour').prepend(clutter.el);
      clutter.come();
      tones.rise();
      const onKey = e => { if (e.key === 'Enter') clutter.clear(); };
      win.addEventListener('keydown', onKey, true);
      return () => { win.removeEventListener('keydown', onKey, true); clutter.el.remove(); };
    },
    tasks: [
      { title: 'Most browsers', line: 'All of this, around every page.', task: 'Sweep it away, or press', keys: ['Enter'], gesture: 'sweep',
        at: () => (clutter.isGone ? null : clutter.top), lit: false,
        isDone: () => clutter.isGone, show: () => clutter.clear(),
        cheer: 'Now the page has the whole window. Your tabs and tools wait at its edges until you want them.' },
    ],
  };
}

// The window behind the bubble changes with every press.
export function look({ root, settings, files }) {
  const body = () => {
    const presets = presetTiles(settings, () => root.getAttribute('data-vt-bg'));
    const backgrounds = backgroundTiles({ settings, files });
    const accent = settingControl(settings, 'appearance.accent', 'vt-tour-accent');
    const update = () => { presets.update(); backgrounds.update(); accent.update(settings.get('appearance.accent')); };
    return {
      el: h('div', { class: 'vt-tour-look' },
        h('div', { class: 'vt-st-presets', role: 'group', 'aria-label': 'Look' }, ...presets.els),
        h('div', { class: 'vt-st-bgs', role: 'group', 'aria-label': 'Background' }, ...backgrounds.els), backgrounds.note,
        h('div', { role: 'group', 'aria-label': 'Accent colour' }, accent.el)),
      enter() { update(); return settings.on('*', update); },
    };
  };
  return { name: 'look', tasks: [{ title: 'Pick your glass', line: 'Vitre is glass in front of a picture. Pick what you like, all of it can be changed later.', body, wide: true, next: 'Looks good' }] };
}
