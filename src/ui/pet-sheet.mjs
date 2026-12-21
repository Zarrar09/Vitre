// Turns pictures drawn as text (pet-sprites.mjs) into one small SVG with the pictures side by
// side. It stays sharp at any scale of the screen, and showing another pose only moves it.

export const POSES = ['stand', 'step', 'blink', 'sleep'];

export const rowsOf = picture => picture.trim().split('\n');

// Each colour is one path; pixels next to each other in a row are one piece of it.
export function sheetSvg(colours, pictures) {
  const paths = new Map();
  const size = rowsOf(pictures[0]).length;
  pictures.forEach((picture, n) => rowsOf(picture).forEach((row, y) => {
    for (const run of row.matchAll(/([a-z])\1*/g)) {
      const [{ length }, letter] = run;
      paths.set(letter, `${paths.get(letter) ?? ''}M${n * size + run.index} ${y}h${length}v1h-${length}z`);
    }
  }));
  const drawn = [...paths].map(([letter, d]) => `<path fill="${colours[letter]}" d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size * pictures.length} ${size}" shape-rendering="crispEdges">${drawn}</svg>`;
}

const cssUrl = svg => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

export const petImage = pet => cssUrl(sheetSvg(pet.colours, POSES.map(pose => pet[pose])));
export const thingImage = ({ colours, picture }) => cssUrl(sheetSvg(colours, [picture]));
