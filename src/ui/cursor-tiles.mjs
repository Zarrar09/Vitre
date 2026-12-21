// The cursors to pick from in the settings (issue #168): each as it looks on a page, over a
// link and in text, on a light, a coloured and a dark ground.

import { h } from './dom.mjs';
import { CURSOR_NAMES } from '../core/cursors.mjs';
import { drawCursor, usesAccent } from './cursor-looks.mjs';

const SHOWN = ['default', 'pointer', 'text'];
const SIDE = 32;

// Gives the tiles and update(), which marks the one in use and draws in the current accent.
export function cursorTiles(settings) {
  const tiles = Object.entries(CURSOR_NAMES).map(([look, name]) => {
    const pictures = SHOWN.map(shape => h('canvas', { 'data-shape': shape }));
    return { look, pictures, el: h('button', {
      class: 'vt-st-bg', type: 'button', 'data-cursor': look, 'aria-pressed': 'false', onclick: () => settings.set('appearance.cursor', look),
    }, h('span', { class: 'vt-st-bg-swatch vt-st-cursor', 'aria-hidden': 'true' }, ...pictures), h('span', { class: 'vt-st-preset-name', text: name })) };
  });
  let drawnIn = null;
  const draw = accent => {
    for (const { look, pictures } of tiles) {
      if (drawnIn !== null && !usesAccent(look)) continue;
      for (const canvas of pictures) {
        const px = SIDE * Math.ceil(canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1);
        canvas.width = canvas.height = px;
        drawCursor(canvas.getContext('2d'), { look, shape: canvas.dataset.shape, px, accent });
      }
    }
    drawnIn = accent;
  };
  return {
    els: tiles.map(t => t.el),
    update() {
      const accent = settings.get('appearance.accent');
      if (accent !== drawnIn) draw(accent);
      for (const { look, el } of tiles) el.setAttribute('aria-pressed', String(look === settings.get('appearance.cursor')));
    },
  };
}
