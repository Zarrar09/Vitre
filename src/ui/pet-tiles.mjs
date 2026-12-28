// The pets to pick from, each as it stands on the notch. Pointed at, it walks on the spot.

import { h } from './dom.mjs';
import { PET_NAMES } from '../core/pet.mjs';
import { PETS } from './pet-sprites.mjs';
import { petImage } from './pet-sheet.mjs';
import { PetBody } from './pet-body.mjs';
import { TRICKS, tricksOf } from '../core/pet-growth.mjs';

const ROOM = 30;            // to either side of the pet that shows its tricks, in its own pixels

export const petPicture = kind => h('span', { class: 'vt-pet-picture', 'aria-hidden': 'true', style: { backgroundImage: petImage(PETS[kind]) } });

// Gives the tiles and update(), which marks the one that is there. withNone: and one for no pet.
export function petTiles(settings, { withNone = false } = {}) {
  const tile = (kind, name, picture) => ({ kind, el: h('button', {
    class: 'vt-pet-tile', type: 'button', title: name, 'aria-label': name, 'aria-pressed': 'false', onclick: () => settings.set('notch.pet', kind),
  }, picture) });
  const tiles = Object.entries(PET_NAMES).map(([kind, name]) => tile(kind, name, petPicture(kind)));
  if (withNone) tiles.push(tile('none', 'No pet', 'None'));
  return {
    els: tiles.map(tile => tile.el),
    update() { for (const { kind, el } of tiles) el.setAttribute('aria-pressed', String(kind === settings.get('notch.pet'))); },
  };
}

// What the pet has learned (issue #382): a press on a trick has it do that one. growth: the PetGrowth.
function petTricks({ settings, motion, growth }) {
  const body = new PetBody({ motion });
  const list = h('div', { class: 'vt-pet-tricks' });
  const el = h('div', { class: 'vt-pet-lesson' }, h('div', { class: 'vt-pet-stage', 'aria-hidden': 'true' }, body.el), list);
  const perform = name => { body.place(0); body.face(false); body.perform(name, ROOM); };
  return {
    el,
    update() {
      const kind = settings.get('notch.pet'), known = growth.known(kind);
      el.hidden = !PETS[kind];
      body.stop();
      if (el.hidden) return;
      body.become(kind);
      body.show('stand');
      list.replaceChildren(
        ...known.map(name => h('button', { class: 'vt-st-btn', type: 'button', text: TRICKS[name], disabled: !body.moves, onclick: () => perform(name) })),
        ...(known.length < tricksOf(kind).length ? [h('span', { class: 'vt-st-help', text: known.length ? 'More with time' : 'It learns tricks with time' })] : []),
      );
    },
  };
}

// The rows about the pet in the settings.
export function petRow({ settings, motion, growth }) {
  const tiles = petTiles(settings, { withNone: true }), tricks = petTricks({ settings, motion, growth });
  const update = () => { tiles.update(); tricks.update(); };
  update();
  const words = `pet animal pixel none tricks ${Object.values(PET_NAMES).join(' ')}`.toLowerCase();
  return {
    el: h('div', { class: 'vt-st-pets', 'data-key': 'notch.pet', 'data-search': words }, h('div', { class: 'vt-pet-tiles', role: 'group', 'aria-label': 'Pet' }, ...tiles.els), tricks.el),
    update, keys: ['notch.pet', 'motion.mode'], off: growth.on(update),
  };
}
