// The packs that Vitre's own icons are drawn from (issue #59), and an icon pack as a file to share.
// A pack of someone's own is one of these with icons of their own in place of some.

import { cleanDrawing } from './svg-icon.mjs';

export const PACKS = { outline: 'Outline', filled: 'Filled', twotone: 'Two-tone' };

const SOFT = '0.3';   // the inside of a two-tone icon

const shapesOf = (paths, look) => paths.map(d => ['path', { d, ...look }]);

// How an icon is drawn in a pack, as { box, shapes }. outline and filled hold the path data of
// both sets by name. An icon with no filled one, such as the star that is filled only for a page
// that is bookmarked, stays an outline in every pack.
export function packDrawing(name, pack, { box, outline, filled }) {
  const line = outline[name] ?? outline.dot, full = filled[name];
  if (!full || pack === 'outline') return { box, shapes: shapesOf(line) };
  if (pack === 'filled') return { box, shapes: shapesOf(full) };
  return { box, shapes: [...shapesOf(full, { opacity: SOFT }), ...shapesOf(line)] };
}

// The name of the icon an SVG file is for, or null: search.svg, and Search.SVG too.
export function iconNameOf(file, names) {
  const base = file.replace(/^.*[\\/]/, '').replace(/\.svg$/i, '').toLowerCase();
  return names.find(name => name.toLowerCase() === base) ?? null;
}

// own: drawings by icon name.
export function packFile({ pack, own }) {
  return { vitre: 'icons', version: 1, pack, icons: own };
}

// What is in such a file, whoever made it: { pack, own, left }, with left the number of icons
// that Vitre has no place for or that will not do.
export function readPackFile(data, names) {
  if (data?.vitre !== 'icons' || !Object.hasOwn(PACKS, data.pack)) throw Object.assign(new Error('Not an icon pack'), { reason: 'That is not an icon pack of Vitre\u2019s' });
  const own = {};
  let left = 0;
  for (const [name, icon] of Object.entries(data.icons ?? {})) {
    const drawing = names.includes(name) ? cleanDrawing(icon) : null;
    if (drawing) own[name] = drawing; else left++;
  }
  return { pack: data.pack, own, left };
}
