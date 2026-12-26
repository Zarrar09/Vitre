// The addresses of the pictures that come with Vitre as backgrounds. They are drawn by
// scripts/render-backgrounds.mjs.

import { isScene } from '../core/backgrounds.mjs';

// The address of a background's picture, or null for one that is not a picture of Vitre's.
export const sceneUrl = kind => (isScene(kind) ? new URL(`./backgrounds/${kind}.webp`, import.meta.url).href : null);
