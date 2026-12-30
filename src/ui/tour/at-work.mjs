// Pages side by side, notes over them, and the settings. What can be set is in yours.mjs.

import { hasNotch, edgeBox, keysOf } from './things.mjs';
import { comboKeys, formatCombo } from '../../core/hotkeys.mjs';

const GEAR_MS = 9000;       // the tabs stay this long for the gear to be pressed
const GLIDE_MS = 1700;      // the notch going down and back for someone who watches

export function split(parts) {
  const { win, model, tabs, pages, picker, settings, platform } = parts;
  if (!picker) return null;
  const tiles = () => { const tab = model.active(); return tab ? tabs.splitOf(tab.id) : { ids: [], layout: {} }; };
  const isSplit = () => tiles().ids.length > 1;
  const other = () => { const { ids } = tiles(), at = ids.indexOf(model.active()?.id); return ids[(at + 1) % ids.length]; };
  // Which half of the window it has, with room for the line around it.
  const otherBox = () => {
    const { ids, layout } = tiles();
    if (ids.length !== 2) return null;
    const { innerWidth: w, innerHeight: h } = win, second = ids.indexOf(other()), IN = 26;
    const box = layout.stacked ? { x: 0, y: second * h / 2, w, h: h / 2 } : { x: second * w / 2, y: 0, w: w / 2, h };
    return { x: box.x + IN, y: box.y + IN, w: box.w - 2 * IN, h: box.h - 2 * IN, r: 18 };
  };
  let was = null;         // the tiles and the tab in front as a task found them
  const found = () => { was = { ids: tiles().ids.join(), id: model.active()?.id }; };
  const held = comboKeys(`${settings.get('tabs.tileMoveKeys')}+ArrowLeft`, platform).slice(0, -1);
  const leaves = formatCombo(settings.get('hotkeys.leaveSplit'), platform);
  const pair = () => { if (!isSplit()) tabs.split(pages.show('day'), pages.idOf('night') ?? pages.show('night')); };
  return {
    name: 'split', page: 'day',
    // Night first, so that it is the tab used last, which the picker offers.
    enter() {
      pages.show('night');
      pages.show('day');
      return () => {
        picker.close({ restore: false });
        if (model.active()?.split) tabs.endSplit(model.active().id);
      };
    },
    tasks: [
      { title: 'Two pages at once', line: 'Put pages side by side, to read in one and write in the other.', task: 'Split the window.', keys: keysOf(parts, 'hotkeys.split'),
        beside: () => (picker.isOpen ? picker.panel : null), isDone: () => picker.isOpen || isSplit(), show: () => picker.open(pages.show('day')) },
      { title: 'Put Night beside it', line: 'Any open tab can go here, or a new one.', task: 'Press Night, or Enter.', gesture: 'press', keepsFocus: true,
        at: () => picker.list.querySelector('.vt-on') ?? picker.panel, holds: () => picker.isOpen || isSplit(), isDone: isSplit,
        show() { picker.close({ restore: false }); pair(); } },
      { title: 'Now point at the other', line: 'You use the page that you point at, without a click.', task: 'Move over to the other one.', gesture: 'point', lit: false, enter: found,
        at: otherBox, holds: isSplit, isDone: () => isSplit() && model.active()?.id !== was.id, show: () => tabs.activate(other()),
        cheer: 'The coloured line is around the one that hears your keys.' },
      { title: 'And move them around', line: 'They change places as you like.', task: 'Hold and press an arrow.', keys: [...held, 'Left', 'Right'], rounds: [[...held, 'Right'], [...held, 'Left']], enter: found,
        holds: isSplit, isDone: () => isSplit() && tiles().ids.join() !== was.ids,
        show() {
          const { ids, layout } = tiles(), first = ids[0] === model.active()?.id;
          tabs.moveTile(model.active().id, layout.stacked ? (first ? 'down' : 'up') : (first ? 'right' : 'left'));
        },
        cheer: `Up to four pages fit in one window.${leaves ? ` ${leaves} takes one out again.` : ''}` },
    ],
  };
}

export function notes(parts) {
  const { pad } = parts;
  let had = 0;
  return {
    name: 'notes', page: 'day',
    enter: () => () => pad.close(),
    tasks: [
      { title: 'Notes, over any page', line: 'A pad that floats over what you read, to jot something down or work it out.', task: 'Open it.', keys: keysOf(parts, 'hotkeys.pad'), beside: () => (pad.isOpen ? pad.el : null), side: 'left', isDone: () => pad.isOpen, show: () => pad.open() },
      { title: 'Draw something', line: 'Pens, a marker and an eraser are at its foot. You can type on it as well.', task: 'Draw on it.', gesture: 'draw', keepsFocus: true, lit: false, side: 'left', enter() { had = pad.items.length; },
        at: () => pad.bodyEl, holds: () => pad.isOpen, isDone: () => pad.items.length > had, show() { had = -1; },
        cheer: 'It all stays there. Move the pad where you like, close it, and open it again another day.' },
    ],
  };
}

export function settings(parts) {
  const { win, settings: store, settingsPage, dock } = parts;
  const PLACED = ['notch.place', 'notch.gap', 'sidebar.side'], place = () => PLACED.map(key => store.get(key)).join();
  const picture = () => settingsPage.element?.querySelector('.vt-st-edgerow .vt-st-notch');
  const gear = () => win.document.querySelector('.vitre .vt-sb-settings');
  let was = '';

  // Down and back again, as a hand would, without a trace in what is stored.
  const glide = () => {
    const from = store.get('notch.place'), by = from > 60 ? -16 : 16, start = win.performance.now();
    const step = now => {
      const part = Math.min(1, (now - start) / GLIDE_MS);
      store.tryOn(part < 1 ? { 'notch.place': Math.round(from + by * Math.sin(part * Math.PI)) } : {});
      if (part < 1) win.requestAnimationFrame(step); else was = '';
    };
    win.requestAnimationFrame(step);
  };
  const isAway = () => dock.state === 'hidden' && store.get('sidebar.revealOnEdge');
  return {
    name: 'settings', page: 'day',
    enter: () => () => settingsPage.close(),
    tasks: [
      { title: 'Where to change things', line: 'Nearly all that you saw can look and work another way.', task: () => (isAway() ? 'Bring in your tabs for the gear, or press' : 'Press the gear, or'), keys: keysOf(parts, 'hotkeys.settings'), gesture: () => (isAway() ? 'push' : 'press'),
        at: () => (isAway() ? edgeBox({ win, settings: store }) : dock.state === 'hidden' ? null : gear()), isDone: () => settingsPage.isOpen, press: () => settingsPage.open(),
        show() {
          if (!isAway()) { settingsPage.open(); dock.hide(); return null; }      // the real notch shows again
          dock.peek({ wait: GEAR_MS });
          return 'more';        // then the gear
        } },
      { title: 'Drag the notch', line: 'Put it where your hand is. The real one goes along.', task: 'Drag it in this picture.', gesture: 'drag', lit: 'ring', beside: () => picture()?.closest('.vt-st-edgerow'), side: 'left', keepsFocus: true, fits: () => hasNotch(store),
        enter() { settingsPage.show('notch'); was = place(); },
        at: picture, holds: () => settingsPage.isOpen, isDone: () => place() !== was && !win.document.querySelector('.vt-guides[data-on]'), show: glide,
        cheer: 'Anywhere along the edge, on either side of the window.' },
    ],
  };
}
