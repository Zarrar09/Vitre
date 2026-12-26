// The pets to pick from, each as it stands on the notch. Pointed at, it walks on the spot.

import { h } from './dom.mjs';
import { PET_NAMES } from '../core/pet.mjs';
import { PETS } from './pet-sprites.mjs';
import { petImage } from './pet-sheet.mjs';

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

// The row of them in the settings.
export function petRow(settings) {
  const { els, update } = petTiles(settings, { withNone: true });
  update();
  const words = `pet animal pixel none ${Object.values(PET_NAMES).join(' ')}`.toLowerCase();
  return { el: h('div', { class: 'vt-st-pets', role: 'group', 'aria-label': 'Pet', 'data-key': 'notch.pet', 'data-search': words }, ...els), update, keys: ['notch.pet'] };
}
