// A row to choose a colour of a part of the window in (issue #60): Auto leaves it to the theme, then a
// few that go together, and any other in the system's own colour window. colour-panel.css draws it.

import { h } from './dom.mjs';
import { ROLES } from '../core/part-colours.mjs';

const SWATCHES = {
  glass: { '#1f2a44': 'Night', '#24382f': 'Forest', '#43273a': 'Plum', '#f3eee3': 'Sand', '#e4ecf7': 'Mist' },
  text: { '#ffffff': 'White', '#f4e7cf': 'Cream', '#cfe3ff': 'Ice', '#1d1d1f': 'Black', '#2b2a55': 'Ink' },
  highlight: { '#5e5ce6': 'Indigo', '#ffb547': 'Amber', '#30b27a': 'Green', '#ff6b8a': 'Rose', '#3a9bdc': 'Blue' },
};

// role: a name of ROLES. pick(colour): '' for Auto. label: what the row says, if not the role's name.
// Gives { el, update(colour) }.
export function colourRow({ role, pick, label = ROLES[role] }) {
  const button = (colour, name, props) => h('button', { type: 'button', title: name, 'aria-label': `${label}: ${name}`, 'data-colour': colour, onclick: () => pick(colour), ...props });
  const buttons = [
    button('', 'Auto', { class: 'vt-cp-auto', text: 'Auto' }),
    ...Object.entries(SWATCHES[role]).map(([colour, name]) => button(colour, name, { class: 'vt-st-swatch', style: { background: colour } })),
  ];
  const input = h('input', { type: 'color', class: 'vt-st-color', title: 'Another colour', 'aria-label': `${label}: another colour`, oninput: e => pick(e.target.value) });
  return {
    el: h('div', { class: 'vt-st-row vt-cp-row', role: 'group', 'aria-label': label }, h('span', { class: 'vt-st-label', text: label }), buttons, input),
    update(colour) {
      const known = buttons.find(b => b.dataset.colour === colour);
      for (const b of buttons) { b.setAttribute('aria-pressed', String(b === known)); b.classList.toggle('vt-on', b === known); }
      input.classList.toggle('vt-on', !known);
      input.style.setProperty('--vt-cp-own', known ? 'transparent' : colour);
      if (colour) input.value = colour;
    },
  };
}
