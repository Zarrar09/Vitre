// How much can be changed, shown on the window itself (issue #361). With the tabs and the notch both in
// sight it goes through one thing after the other by itself, with the very controls that change it. A
// press on any of them stops that, and they are there to be tried. What was only shown is gone again
// with the next one: nothing of it is stored (Settings.tryOn).

import { h } from '../dom.mjs';
import { icon } from '../icon.mjs';
import { backgroundTiles } from '../background-tiles.mjs';
import { colourRow } from '../colour-row.mjs';
import { cursorTiles } from '../cursor-tiles.mjs';
import { settingControl } from '../setting-controls.mjs';
import { colourSetting } from '../../core/part-colours.mjs';
import { besideTabs } from './things.mjs';

const FIRST_MS = 1400;     // before it begins, to see where everything is
const LOOK_MS = 1600;      // each look
const SCENE = { 'sidebar.autoHide': false, 'sidebar.keepNotch': true, 'sidebar.notch': 'all' };
const DONE = 'Press any of them and try it. The settings have all of this, and more.';

const notchGlass = colourSetting('notch', 'glass'), windowsGlass = colourSetting('windows', 'glass');

// What is gone through. keys: the settings it changes, each with a control of its type unless make()
// has something better for it. looks: what is shown of it, one after the other.
const PARTS = [
  { name: 'Accent', sign: 'drop', line: 'One colour marks all that is chosen.', keys: ['appearance.accent'],
    looks: ['#ff375f', '#ff9f0a', '#30d158'].map(colour => ({ 'appearance.accent': colour })) },
  { name: 'Picture', sign: 'photo', line: 'What is behind the glass: ours, a colour, or a photo of your own.', keys: ['appearance.background'],
    looks: ['aurora', 'dusk', 'mist'].map(name => ({ 'appearance.background': name })) },
  { name: 'Glass', sign: 'blur', line: 'As clear as water, or frosted.', keys: ['appearance.sidebarGlass', 'appearance.tint'],
    looks: [{ 'appearance.sidebarGlass': 'clear' }, { 'appearance.sidebarGlass': 'frosted' }, { 'appearance.sidebarGlass': 'clear', 'appearance.tint': 'light' }].map(look => ({ 'appearance.background': 'mist', ...look })) },
  { name: 'Notch', sign: 'apps', line: 'Its colour, how thick it is and how round.', keys: [notchGlass, 'notch.thickness', 'notch.roundness'],
    looks: [{ [notchGlass]: '#43273a' }, { [notchGlass]: '#f3eee3', 'notch.thickness': 140 }, { [notchGlass]: '#24382f', 'notch.thickness': 140, 'notch.roundness': 40 }] },
  { name: 'Windows', sign: 'window', line: 'The settings, the notes and every other panel, such as this one.', keys: [windowsGlass, 'appearance.radius'],
    looks: [{ [windowsGlass]: '#24382f' }, { [windowsGlass]: '#f3eee3' }, { 'appearance.radius': 4 }] },
  { name: 'Icons', sign: 'shapes', line: 'Lines, filled or in two tones, and sites in their own colours.', keys: ['appearance.iconPack', 'appearance.siteIcons'],
    looks: [{ 'appearance.iconPack': 'filled' }, { 'appearance.iconPack': 'twotone' }, { 'appearance.siteIcons': 'colour' }] },
  { name: 'Cursor', sign: 'cursor', line: 'Your pointer, on every page.', keys: ['appearance.cursor'], needs: 'cursors',
    looks: ['black', 'glass', 'dot', 'pixel'].map(name => ({ 'appearance.cursor': name })) },
];

const row = (label, control) => h('div', { class: 'vt-st-row' }, h('div', { class: 'vt-st-label', text: label }), h('div', { class: 'vt-st-control' }, control));

// The controls of a part, as they are in the settings: { el, update() }.
function controlsOf({ name, keys }, { settings, files }) {
  const tiles = { Picture: () => backgroundTiles({ settings, files }), Cursor: () => cursorTiles(settings) }[name]?.();
  if (tiles) return { el: h('div', { class: 'vt-st-bgs', role: 'group', 'aria-label': name }, ...tiles.els), update: () => tiles.update() };
  const controls = keys.map(key => {
    const update = control => () => control.update(settings.get(key));
    if (key.endsWith('.glass')) { const own = colourRow({ role: 'glass', label: 'Colour', pick: colour => settings.set(key, colour) }); return { el: own.el, update: update(own) }; }
    const control = settingControl(settings, key, `vt-tour-${key.replaceAll('.', '-')}`);
    return { el: keys.length > 1 ? row(settings.def(key).label, control.el) : control.el, update: update(control) };
  });
  const els = controls.map(control => control.el);
  return { el: keys.length > 1 ? h('div', { class: 'vt-st-group' }, ...els) : h('div', { role: 'group', 'aria-label': name }, ...els), update() { for (const control of controls) control.update(); } };
}

export function yours(parts) {
  const { win, root, settings, motion, pages } = parts;
  let line = '';

  const body = () => {
    const shown = PARTS.filter(({ needs }) => !needs || parts[needs]).map(part => ({ ...part, ...controlsOf(part, parts) }));
    const tabs = shown.map(part => h('button', { class: 'vt-tour-part', type: 'button', 'aria-pressed': 'false', onclick: () => choose(part) }, icon(part.sign), h('span', { text: part.name })));
    const el = h('div', { class: 'vt-tour-yours' }, h('div', { class: 'vt-tour-parts', role: 'group', 'aria-label': 'What to change' }, ...tabs), h('div', { class: 'vt-tour-controls' }, ...shown.map(part => part.el)));
    const update = () => { for (const part of shown) part.update(); };
    const choose = part => {
      line = part.line;
      shown.forEach((other, i) => { tabs[i].setAttribute('aria-pressed', String(other === part)); other.el.toggleAttribute('data-on', other === part); other.el.toggleAttribute('inert', other !== part); });
    };

    let timer = 0;
    const stop = () => {
      if (!timer) return;
      win.clearTimeout(timer);
      timer = 0;
      settings.tryOn(SCENE);
    };
    const play = () => {
      const looks = shown.flatMap(part => part.looks.map(look => ({ part, look })));
      let i = 0;
      const next = () => {
        if (i === looks.length) { stop(); choose(shown[0]); line = DONE; return; }
        const { part, look } = looks[i++];
        choose(part);
        settings.tryOn({ ...SCENE, ...look });
        timer = win.setTimeout(next, LOOK_MS);
      };
      timer = win.setTimeout(next, FIRST_MS);
    };
    // Before the press does what it does.
    for (const type of ['pointerdown', 'keydown', 'click']) el.addEventListener(type, e => { if (e.key !== 'Tab') stop(); }, true);

    return { el, enter() {
      choose(shown[0]);
      update();
      const off = settings.on('*', update);
      if (motion.effective === 'full') play();
      return () => { off(); stop(); };
    } };
  };

  return {
    name: 'yours',
    enter() {
      for (const name of ['day', 'night']) pages.ready(name);      // for their icons, among the tabs
      pages.leave();
      settings.tryOn(SCENE);
      return () => settings.tryOn();
    },
    tasks: [{ title: 'Make it yours', line: () => line, area: () => besideTabs({ win, root, settings }), body, wide: true, next: 'Looks good' }],
  };
}
