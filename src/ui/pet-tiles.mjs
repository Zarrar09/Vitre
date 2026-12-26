// The pets to pick from, each as it stands on the notch. Pointed at, it walks on the spot.

import { h } from './dom.mjs';
import { PET_NAMES } from '../core/pet.mjs';
import { PETS } from './pet-sprites.mjs';
import { petImage } from './pet-sheet.mjs';

export const petPicture = kind => h('span', { class: 'vt-pet-picture', 'aria-hidden': 'true', style: { backgroundImage: petImage(PETS[kind]) } });

// Gives the tiles and update(), which marks the one that is there.
export function petTiles(settings) {
  const tiles = Object.entries(PET_NAMES).map(([kind, name]) => ({ kind, el: h('button', {
    class: 'vt-pet-tile', type: 'button', title: name, 'aria-label': name, 'aria-pressed': 'false', onclick: () => settings.set('notch.pet', kind),
  }, petPicture(kind)) }));
  return {
    els: tiles.map(tile => tile.el),
    update() { for (const { kind, el } of tiles) el.setAttribute('aria-pressed', String(kind === settings.get('notch.pet'))); },
  };
}
