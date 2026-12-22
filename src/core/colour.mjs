// Colours as numbers, and what reads on what. A colour is [red, green, blue], each 0 to 255.

const HEX = /^#?([0-9a-f]{6})$/i;

export function rgbOf(hex) {
  const digits = HEX.exec(hex.trim())?.[1];
  if (!digits) return null;
  const n = parseInt(digits, 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

// How bright a colour looks, from 0 to 1 (WCAG's relative luminance).
export function luminance(rgb) {
  const [red, green, blue] = rgb.map(value => {
    const part = value / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// From 1, the same, to 21, black on white. Text needs 4.5 to be read with ease.
export function contrast(one, other) {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

// One colour laid over another. cover: how much of what is under it is hidden, from 0 to 1.
export const over = (top, under, cover) => top.map((value, i) => value * cover + under[i] * (1 - cover));

// Black or white for what is written on a button of this colour. It keeps white longer than
// the numbers ask for, as white is what is expected on a strong colour.
export function contrastText(hex) {
  const rgb = rgbOf(hex);
  return rgb && luminance(rgb) > 0.4 ? '#000' : '#fff';
}
