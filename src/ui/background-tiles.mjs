// The backgrounds to pick from in the settings (issue #100): Vitre's own, each drawn as it looks
// in this theme, then a colour of your own and a photo. The colour's tile is the native colour
// input itself, under its swatch, so a click opens the picker directly.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

// Vitre's own, in glass.css as --vt-bg-<name>.
const OWN = { vitre: 'Vitre', aurora: 'Aurora', dusk: 'Dusk', tide: 'Tide' };

// Gives the tiles, a line that says what went wrong with a photo, and update(), which marks the
// one in use. files: the host's, for a photo; without it none is offered.
export function backgroundTiles({ settings, files }) {
  const use = kind => settings.set('appearance.background', kind);
  const photoUrl = () => files?.imageUrl?.(settings.get('appearance.backgroundImage')) ?? null;
  const note = h('div', { class: 'vt-st-bg-note', role: 'status' });
  const name = text => h('span', { class: 'vt-st-preset-name', text });
  const tile = (kind, label, swatch, onclick) => h('button', { class: 'vt-st-bg', type: 'button', 'data-bg': kind, 'aria-pressed': 'false', onclick }, swatch, name(label));

  const own = Object.entries(OWN).map(([kind, label]) =>
    tile(kind, label, h('span', { class: 'vt-st-bg-swatch', style: { background: `var(--vt-bg-${kind})` } }), () => use(kind)));

  const input = h('input', {
    type: 'color', class: 'vt-st-bg-input', 'aria-label': 'Background colour', onclick: () => use('colour'),
    oninput: e => { settings.set('appearance.backgroundColor', e.target.value); use('colour'); },
  });
  const colourSwatch = h('span', { class: 'vt-st-bg-swatch vt-st-bg-colour' }, input);
  const colour = h('label', { class: 'vt-st-bg', 'data-bg': 'colour' }, colourSwatch, name('Colour'));

  // Uses the photo already chosen; once that is in use, a click picks another.
  const pickPhoto = async () => {
    if (photoUrl() && settings.get('appearance.background') !== 'photo') { use('photo'); return; }
    note.textContent = '';
    try {
      const file = await files.pickImage();
      if (!file) return;
      settings.set('appearance.backgroundImage', file);
      use('photo');
    } catch (e) {
      note.textContent = e?.reason ?? 'Could not use that photo';
    }
  };
  const photoSwatch = h('span', { class: 'vt-st-bg-swatch vt-st-bg-photo' }, icon('image'));
  const photo = files?.pickImage ? tile('photo', 'Photo', photoSwatch, pickPhoto) : null;

  return {
    els: [...own, colour, photo].filter(Boolean),
    note,
    update() {
      const url = photoUrl(), wanted = settings.get('appearance.background');
      const kind = wanted === 'photo' && !url ? 'vitre' : wanted;
      for (const el of own) el.setAttribute('aria-pressed', String(el.dataset.bg === kind));
      colour.toggleAttribute('data-on', kind === 'colour');
      input.value = colourSwatch.style.background = settings.get('appearance.backgroundColor');
      if (!photo) return;
      photo.setAttribute('aria-pressed', String(kind === 'photo'));
      photo.title = !url ? 'Choose a photo' : kind === 'photo' ? 'Choose another photo' : 'Use your photo';
      photoSwatch.style.backgroundImage = url ? `url("${url.replace(/["\\]/g, '')}")` : '';
      photoSwatch.toggleAttribute('data-has', !!url);
    },
  };
}
