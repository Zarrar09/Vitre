// The themes to pick from in the settings (issue #111), each a small window in that theme.

import { h } from './dom.mjs';
import { windowPicture } from './window-picture.mjs';
import { PRESETS, applyPreset, currentPreset } from '../core/themes.mjs';

// Gives the tiles and update(), which marks the one in use. backdrop(): the background in use.
export function presetTiles(settings, backdrop) {
  const tiles = Object.entries(PRESETS).map(([name, { label, values }]) => {
    const picture = windowPicture(key => values[key]);
    return { name, picture, el: h('button', {
      class: 'vt-st-preset', type: 'button', 'data-preset': name, 'aria-pressed': 'false', onclick: () => applyPreset(settings, name),
    }, picture, h('span', { class: 'vt-st-preset-name', text: label })) };
  });
  return {
    els: tiles.map(tile => tile.el),
    update() {
      const current = currentPreset(settings);
      for (const { name, el } of tiles) el.setAttribute('aria-pressed', String(name === current));
      // The theme names the background on the root once the change has gone through.
      queueMicrotask(() => {
        const name = backdrop();
        for (const { picture } of tiles) if (name) picture.setAttribute('data-vt-bg', name); else picture.removeAttribute('data-vt-bg');
      });
    },
  };
}
