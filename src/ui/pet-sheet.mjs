// Turns pictures drawn as text (pet-sprites.mjs) into one small SVG with the pictures side by
// side. It stays sharp at any scale of the screen, and showing another pose only moves it.

export const POSES = ['stand', 'step', 'blink', 'sleep'];

// A pet's sheet has an empty column after each pose. At a scale in between, the edge of the window
// that a pose is seen through lies across a pixel of the screen, and the next pose would show there.
const PIXELS = 16, GAP = 1;
export const STRIDE = (PIXELS + GAP) / PIXELS;      // from one pose to the next, in poses
export const SHEET = POSES.length * STRIDE;         // how wide a sheet is, in poses: `425%` in the style sheets

// Where a background that is SHEET poses wide has to be for one of them.
export const posePosition = name => `${(POSES.indexOf(name) * STRIDE / (SHEET - 1)) * 100}% 0`;

export const rowsOf = picture => picture.trim().split('\n');

// Each colour is one path; pixels next to each other in a row are one piece of it.
export function sheetSvg(colours, pictures, gap = 0) {
  const paths = new Map();
  const size = rowsOf(pictures[0]).length, wide = size + gap;
  pictures.forEach((picture, n) => rowsOf(picture).forEach((row, y) => {
    for (const run of row.matchAll(/([a-z])\1*/g)) {
      const [{ length }, letter] = run;
      paths.set(letter, `${paths.get(letter) ?? ''}M${n * wide + run.index} ${y}h${length}v1h-${length}z`);
    }
  }));
  const drawn = [...paths].map(([letter, d]) => `<path fill="${colours[letter]}" d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide * pictures.length} ${size}" shape-rendering="crispEdges">${drawn}</svg>`;
}

const cssUrl = svg => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

export const petImage = pet => cssUrl(sheetSvg(pet.colours, POSES.map(pose => pet[pose]), GAP));
export const thingImage = ({ colours, picture }) => cssUrl(sheetSvg(colours, [picture]));
