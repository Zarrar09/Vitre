// A site's icon on a tile it can be seen on, like an app's icon (issue #130). The icon's
// pixels are read once for each icon and remembered.

import { h } from './dom.mjs';
import { iconTone } from '../core/icon-tone.mjs';

const SIZE = 16;
const KEEP = 200;
const tones = new Map();     // icon address -> its tone

// beside: something next to the tile that takes the icon's colour too, such as its meter.
export function iconTile(src, { beside = null } = {}) {
  const img = h('img', { src, alt: '', draggable: 'false' });
  const tile = h('span', { class: 'vt-tile' }, img);
  const paint = tone => {
    tile.dataset.tone = tone.kind;
    if (tone.color) for (const el of [tile, beside]) el?.style.setProperty('--vt-tone', `rgb(${tone.color.join(' ')})`);
  };
  const known = tones.get(src);
  if (known) paint(known);
  else img.addEventListener('load', () => paint(read(src, img)), { once: true });
  return tile;
}

// Outside the browser's own window an icon from elsewhere cannot be read; it gets a light tile.
function read(src, img) {
  let tone = { kind: 'dark', color: null };
  try {
    const canvas = img.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    tone = iconTone(ctx.getImageData(0, 0, SIZE, SIZE).data);
  } catch { /* keep the default */ }
  if (tones.size >= KEEP) tones.delete(tones.keys().next().value);
  tones.set(src, tone);
  return tone;
}
