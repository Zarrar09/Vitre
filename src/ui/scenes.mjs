// The addresses of the pictures that come with Vitre as backgrounds. They are drawn by
// scripts/render-backgrounds.mjs.

import { isScene } from '../core/backgrounds.mjs';

// The address of a background's picture, or null for one that is not a picture of Vitre's.
export const sceneUrl = kind => (isScene(kind) ? new URL(`./backgrounds/${kind}.webp`, import.meta.url).href : null);

// The background the settings ask for, as theme.mjs puts it on. get(name): of the appearance settings.
// files: has the address of the user's photo. A picture of Vitre's own is shown as such a photo is,
// with everything that goes with one.
export function backgroundOf(get, files) {
  const kind = get('background'), scene = sceneUrl(kind);
  if (scene) return { kind: 'photo', image: scene };
  return { kind, color: get('backgroundColor'), image: files?.imageUrl?.(get('backgroundImage')) ?? null };
}
