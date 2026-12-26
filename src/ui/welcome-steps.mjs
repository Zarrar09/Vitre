// What the welcome goes through (welcome.mjs), one after the other (issues #205 and #328). A step:
//   { title, about, next, page, fits(), make() }
// make gives { el, enter() }, and enter a function for when the step is left. next: what the button
// to the step after it says, if not Continue. page: a page is behind the card, which leaves it room.
// fits(), optional: whether there is anything to show, as the settings are now.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { backgroundTiles } from './background-tiles.mjs';
import { confetti } from './confetti.mjs';
import { moveList } from './move-list.mjs';
import { petPicture, petTiles } from './pet-tiles.mjs';
import { presetTiles } from './preset-tiles.mjs';
import { segments, settingControl } from './setting-controls.mjs';
import { startRows } from './start-rows.mjs';
import { aroundMoves, notchMoves, petMoves, splitMoves } from './welcome-moves.mjs';
import { formatCombo } from '../core/hotkeys.mjs';
import { PET_NAMES } from '../core/pet.mjs';

// parts: { root, settings, platform, files, motion, model, tabs, pages }, the parts of the window
// that are tried, by their names in vitre.mjs: { island, tools, pet, dock, launcher, addressBar,
// picker }, and what start-rows.mjs takes: { startup, importFromBrowser }.
export const welcomeSteps = parts => [lookStep, splitStep, notchStep, petStep, aroundStep, readyStep].map(step => step(parts)).filter(Boolean);

// The window behind the welcome changes with every press.
function lookStep({ root, settings, files }) {
  return {
    title: 'Welcome to Vitre', about: 'Make it yours first. It changes behind this card as you pick.', next: 'Show me around',
    make() {
      const presets = presetTiles(settings, () => root.getAttribute('data-vt-bg'));
      const backgrounds = backgroundTiles({ settings, files });
      const accent = settingControl(settings, 'appearance.accent', 'vt-wl-accent');
      const update = () => { presets.update(); backgrounds.update(); accent.update(settings.get('appearance.accent')); };
      return {
        el: h('div', { class: 'vt-wl-look' },
          h('div', { class: 'vt-st-presets', role: 'group', 'aria-label': 'Look' }, ...presets.els),
          h('div', { class: 'vt-st-bgs', role: 'group', 'aria-label': 'Background' }, ...backgrounds.els), backgrounds.note,
          h('div', { role: 'group', 'aria-label': 'Accent colour' }, accent.el)),
        enter() { update(); return settings.on('*', update); },
      };
    },
  };
}

// The pet is glad for whoever tried everything.
const tried = (moves, pet) => moveList(moves, { onAll: () => pet.cheer() });

function splitStep(parts) {
  const { model, tabs, pages, pet, picker } = parts;
  if (!picker) return null;
  return {
    title: 'Two pages at once', about: 'The window splits like a tiling desktop. Try it on Day and Night.', page: true,
    make() {
      const list = tried(() => splitMoves(parts), pet);
      return { el: list.el, enter() {
        pages.show('night');
        pages.show('day');
        const leave = list.enter();
        return () => {
          leave();
          picker.close({ restore: false });
          const tab = model.active();
          if (tab?.split) tabs.endSplit(tab.id);
        };
      } };
    },
  };
}

// With the tabs always open there is no notch.
const hasNotch = settings => settings.get('sidebar.autoHide') && settings.get('sidebar.notch') === 'all';

function notchStep(parts) {
  const { pages, pet, settings, tools } = parts;
  return {
    title: 'The notch', about: 'It lives at the edge and shows what goes on. The tabs you use all the time belong on it.', page: true, fits: () => hasNotch(settings),
    make() {
      const list = tried(() => notchMoves(parts), pet);
      return { el: list.el, enter() { pages.show('day'); const leave = list.enter(); return () => { leave(); tools.stopQuietTimer(); }; } };
    },
  };
}

function petStep(parts) {
  const { pages, pet, settings } = parts;
  return {
    title: 'Somebody lives there', about: 'Pick who. They walk on the notch, sleep when it is quiet, and get hungry.', page: true, fits: () => hasNotch(settings),
    make() {
      const tiles = petTiles(settings), list = tried(() => petMoves(parts), pet);
      const el = h('div', { class: 'vt-wl-pets' }, h('div', { class: 'vt-pet-tiles', role: 'group', 'aria-label': 'Pet' }, ...tiles.els), list.el);
      return { el, enter() {
        pages.show('day');
        let leave = list.enter();
        tiles.update();
        // Another pet likes something else.
        const off = settings.on('notch.pet', () => { tiles.update(); leave(); leave = list.enter(); });
        return () => { off(); leave(); };
      } };
    },
  };
}

function aroundStep(parts) {
  const { pages, pet, settings } = parts;
  return {
    title: 'Get around', about: 'Three ways to go anywhere, without a bar on the screen.', page: true,
    make() {
      const list = tried(() => aroundMoves(parts), pet);
      const sidebar = segments({ id: 'vt-wl-sidebar', label: 'Tabs at the side', choices: [[true, 'Tuck away'], [false, 'Stay']], pick: hides => settings.set('sidebar.autoHide', hides) });
      const el = h('div', { class: 'vt-wl-around' }, list.el, h('div', { class: 'vt-wl-choice' }, h('span', { text: 'Tabs at the side' }), sidebar.el));
      return { el, enter() {
        pages.show('day');
        const leave = list.enter(), update = () => sidebar.update(settings.get('sidebar.autoHide'));
        update();
        const off = settings.on('sidebar.autoHide', update);
        return () => { off(); leave(); };
      } };
    },
  };
}

const LATER = [['note', 'Notes', 'hotkeys.pad'], ['bookmark', 'Bookmarks', 'hotkeys.bookmarks'], ['tabs', 'Switch tabs', 'hotkeys.switchTabs'], ['gear', 'Settings', 'hotkeys.settings']];

function readyStep({ root, settings, platform, motion, pages, startup, importFromBrowser }) {
  return {
    title: 'You are set', about: 'What is here is up to you, and in the settings later on.', next: 'Start browsing',
    make() {
      const { els, refresh } = startRows({ startup, importFromBrowser });
      const win = root.ownerDocument.defaultView, friend = h('div', { class: 'vt-wl-friend' });
      const later = LATER.filter(([, , key]) => settings.get(key)).map(([sign, name, key]) => h('div', { class: 'vt-wl-later' }, icon(sign),
        h('span', {}, name, h('span', { class: 'vt-st-help', text: formatCombo(settings.get(key), platform) }))));
      return {
        el: h('div', { class: 'vt-wl-ready' }, friend, els.length ? h('div', { class: 'vt-st-group' }, ...els) : null, h('div', { class: 'vt-wl-laters' }, ...later)),
        enter() {
          pages.close();
          const kind = settings.get('notch.pet');
          friend.replaceChildren(petPicture(PET_NAMES[kind] ? kind : 'cat'));
          confetti(friend, { root, motion });
          // Coming back from the system's settings, the default browser may be another one.
          refresh();
          win.addEventListener('focus', refresh);
          return () => win.removeEventListener('focus', refresh);
        },
      };
    },
  };
}
