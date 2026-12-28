// Profiles (issue #285): the browser once more, for another person or another side of the same one,
// with tabs, bookmarks, passwords and settings of its own. Here is what can be said about one, and
// what a new one starts with. The browser keeps them (src/hosts/firefox/profiles.mjs).
//
// A profile's look is what it is told apart by: the light its pane is lit with, the pet that sits on
// it and its picture. The picture is '' for the pet, or a value of the profile.picture setting.

import { PET_NAMES } from './pet.mjs';
import { PICTURE } from './profile-picture.mjs';
import { validate } from './settings.mjs';

export const NAME_LENGTH = 24;
export const FIRST_NAME = 'Personal';      // of the one that was there before there were several

// colours: from the top of the fan of light to its foot. accent and background: what goes with it in
// a new profile.
export const LIGHTS = {
  aurora: { name: 'Aurora', colours: ['#4f74ff', '#8f6bf0', '#2bb8b4'], accent: '#6d63e8', background: 'aurora' },
  tide: { name: 'Tide', colours: ['#2f8bff', '#3fb4ff', '#2be0c0'], accent: '#2b80df', background: 'tide' },
  dusk: { name: 'Dusk', colours: ['#ff8a5c', '#e0569b', '#7d4be0'], accent: '#cb4d8b', background: 'dusk' },
  ember: { name: 'Ember', colours: ['#ff4d3d', '#ff8a2e', '#ffc94a'], accent: '#d4542f', background: 'dusk' },
  meadow: { name: 'Meadow', colours: ['#1fb57a', '#8fd14a', '#2bb8b4'], accent: '#2a9163', background: 'aurora' },
  rose: { name: 'Rose', colours: ['#ff6fa8', '#ff9d86', '#b987ff'], accent: '#cc5680', background: 'dusk' },
  silver: { name: 'Silver', colours: ['#dfe6ff', '#aab4d4', '#76819f'], accent: '#717b99', background: 'vitre' },
};

const FIRST_LOOK = { light: 'aurora', pet: 'cat', picture: '' };
const MAY_BE = {
  light: value => Object.hasOwn(LIGHTS, value),
  pet: value => value === 'none' || Object.hasOwn(PET_NAMES, value),
  picture: value => value === '' || (typeof value === 'string' && PICTURE.test(value)),
};

// A look out of what was kept, which may be from another version or nothing at all.
export function readLook(kept) {
  return Object.fromEntries(Object.entries(FIRST_LOOK).map(([part, first]) => [part, MAY_BE[part](kept?.[part]) ? kept[part] : first]));
}

export const sameLook = (a, b) => Object.keys(FIRST_LOOK).every(part => a[part] === b[part]);

export const cleanName = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH).trim();

// One or two letters for a name, as the profile.picture setting has them: 'Sara' is S, 'Night shift' NS.
export function initialsOf(name) {
  const letters = cleanName(name).split(' ').map(word => /[\p{L}\p{N}]/u.exec(word)?.[0] ?? '').join('');
  return [...letters].slice(0, 2).join('').toUpperCase().slice(0, 2) || 'V';
}

// The light and the pet that none of the others has yet, for the next one, or the first when all are taken.
export const freeLight = profiles => Object.keys(LIGHTS).find(light => !profiles.some(p => p.look.light === light)) ?? FIRST_LOOK.light;
export const freePet = profiles => Object.keys(PET_NAMES).find(pet => !profiles.some(p => p.look.pet === pet)) ?? FIRST_LOOK.pet;

// The settings a new profile starts with, by their keys. copied: those of the profile it is to be like,
// or null for a fresh one, which gets the colours that go with its light.
export function firstSettings(look, copied, schema) {
  const { accent, background } = LIGHTS[look.light];
  const from = copied ?? { 'appearance.accent': accent, 'appearance.background': background };
  const wanted = { ...from, 'notch.pet': look.pet, 'profile.picture': look.picture };
  return Object.fromEntries(Object.entries(wanted).filter(([key, value]) => schema[key] && validate(schema[key], value).ok));
}
