// Hands the colours of each part to the stylesheet that paints with them (part-colours.css):
// a variable for each colour, and data-vt-own with the names of those that are set.

import { contrastText, rgbOf } from '../core/colour.mjs';
import { PARTS } from '../core/part-colours.mjs';

const ATTRIBUTE = 'data-vt-own';
const variable = (part, name) => `--vt-${part}-${name}`;

// colours: for each part, what partColours() of core/part-colours.mjs says.
export function showPartColours(el, colours) {
  clearPartColours(el);
  const own = [];
  const use = (part, role, values) => {
    own.push(`${part}-${role}`);
    for (const [name, value] of Object.entries(values)) el.style.setProperty(variable(part, name), value);
  };
  for (const [part, { glass, text, highlight, tone }] of Object.entries(colours)) {
    if (glass) {
      use(part, 'glass', { glass: rgbOf(glass).join(' ') });
      own.push(`${part}-${tone}`);
    }
    if (text) use(part, 'text', { text });
    if (highlight) use(part, 'highlight', { highlight, 'on-highlight': contrastText(highlight) });
  }
  if (own.length) el.setAttribute(ATTRIBUTE, own.join(' '));
}

export function clearPartColours(el) {
  el.removeAttribute(ATTRIBUTE);
  for (const part of Object.keys(PARTS)) for (const name of ['glass', 'text', 'highlight', 'on-highlight']) el.style.removeProperty(variable(part, name));
}
