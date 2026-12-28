// A profile's picture as a file, for the small badge that Firefox puts on the button in the taskbar
// when there are several (issue #285): its light, and on it its pet, its letters or its photo.

import { PETS } from './pet-sprites.mjs';
import { POSES, rowsOf } from './pet-sheet.mjs';
import { LIGHTS, initialsOf } from '../core/profiles.mjs';
import { pictureKind } from '../core/profile-picture.mjs';

const SIZE = 64, PET = 48;     // three pixels of the badge for one of the pet

// profile: { name, look, photo }. Resolves to a PNG.
export async function profileBadge({ name, look, photo }) {
  const canvas = new OffscreenCanvas(SIZE, SIZE), pen = canvas.getContext('2d'), kind = pictureKind(look.picture);
  pen.beginPath();
  pen.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, 2 * Math.PI);
  pen.clip();
  const light = pen.createLinearGradient(0, 0, SIZE, SIZE);
  LIGHTS[look.light].colours.forEach((colour, i, { length }) => light.addColorStop(i / (length - 1), colour));
  pen.fillStyle = light;
  pen.fillRect(0, 0, SIZE, SIZE);
  if (kind === 'photo' && photo) await drawPhoto(pen, photo);
  else if (kind === 'none' && PETS[look.pet]) drawPet(pen, PETS[look.pet]);
  else drawWord(pen, kind === 'none' || kind === 'photo' ? initialsOf(name) : look.picture);
  return canvas.convertToBlob({ type: 'image/png' });
}

async function drawPhoto(pen, address) {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  pen.drawImage(picture, 0, 0, SIZE, SIZE);
}

function drawPet(pen, pet) {
  const rows = rowsOf(pet[POSES[0]]), side = PET / rows.length, from = (SIZE - PET) / 2;
  rows.forEach((row, y) => [...row].forEach((letter, x) => {
    if (letter === '.') return;
    pen.fillStyle = pet.colours[letter];
    pen.fillRect(from + x * side, from + y * side, side, side);
  }));
}

function drawWord(pen, text) {
  pen.fillStyle = '#fff';
  pen.font = `650 ${text.length > 1 ? 27 : 34}px "Segoe UI Variable Display", system-ui, sans-serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text, SIZE / 2, SIZE / 2 + 2);
}
