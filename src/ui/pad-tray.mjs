// The tray at the foot of the pad (issue #112): the pens stand in it with their tips in the
// colour they write, and the one in the hand stands out. Beside them what is not a pen, the
// colours, and the thickness. It shows a PadKit (src/core/pad-kit.mjs) and changes it.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { COLOURS, STEPS, TOOLS } from '../core/pad-kit.mjs';
import { PENS } from './ink-painter.mjs';

// Drawn in one tone, 34 by 72, going on below the edge of the window, a part at a time: b is
// the body, d a darker part, e the rubber, and t takes the colour.
const DRAWN = {
  pen: [['b', 'M11.5 27 15.4 11h3.2l3.9 16v45h-11z'], ['t', 'm15.4 11 1-5.6c.1-.6 1.1-.6 1.2 0l1 5.6z'], ['d', 'M11.5 27h11v2.5h-11z'], ['t', 'M11.5 38h11v4h-11z']],
  marker: [['b', 'M9 30c0-3 3-4 3-7v-3h10v3c0 3 3 4 3 7v42H9z'], ['t', 'M13.5 20v-8.5c0-3 1.5-5 3.5-5s3.5 2 3.5 5V20z'], ['d', 'M12 20h10v2.5H12z'], ['t', 'M9 40h16v5H9z']],
  highlighter: [['b', 'M7 32c0-3 3-4 3-7v-2h14v2c0 3 3 4 3 7v40H7z'], ['t', 'M11.5 23v-8.5L22.5 8v15z'], ['d', 'M10 23h14v2.5H10z'], ['t', 'M7 42h20v7H7z']],
  eraser: [['b', 'M8 32h18v40H8z'], ['e', 'M8 32V16c0-5 3-8 9-8s9 3 9 8v16z'], ['d', 'M8 30h18v4.5H8z']],
};
const NAMES = { ...Object.fromEntries(Object.entries(PENS).map(([id, { name }]) => [id, name])), point: 'Pointer', eraser: 'Eraser', select: 'Select', text: 'Text' };
const GLYPHS = { point: 'cursor', select: 'lasso', text: 'text' };
const COLOUR_NAMES = { ink: 'Ink', accent: 'Accent', red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };

function drawing(viewBox) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}
function part(cls, d) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('class', cls);
  path.setAttribute('d', d);
  return path;
}
function instrument(id) {
  const svg = drawing('0 0 34 72');
  svg.append(...DRAWN[id].map(([kind, d]) => part(`vt-pad-${kind}`, d)));
  return svg;
}

// A line as thick as the tool's.
function squiggle() {
  const svg = drawing('0 0 24 24'), path = part('vt-pad-line', 'M4 15c2.5-6 5-6 7-2.5s4.5 3.5 9-3.5');
  svg.append(path);
  return svg;
}

export class PadTray {
  #kit; #off;

  constructor({ kit }) {
    this.#kit = kit;
    const tool = (id, inside, cls) => h('button', { class: cls, type: 'button', role: 'radio', title: NAMES[id], 'aria-label': NAMES[id], 'data-tool': id, onclick: () => kit.pick(id) }, inside);
    this.tools = TOOLS.map(id => (DRAWN[id] ? tool(id, instrument(id), 'vt-pad-tool') : tool(id, icon(GLYPHS[id]), 'vt-tool-icon')));
    this.swatches = COLOURS.map(id => h('button', { class: 'vt-pad-swatch', type: 'button', role: 'radio', title: COLOUR_NAMES[id], 'aria-label': COLOUR_NAMES[id], 'data-colour': id, onclick: () => kit.colour(id) }));
    this.stepBtn = h('button', { class: 'vt-tool-icon vt-pad-step', type: 'button', onclick: () => kit.nextStep() }, squiggle());
    this.el = h('div', { class: 'vt-pad-tray' },
      h('div', { class: 'vt-pad-tools', role: 'radiogroup', 'aria-label': 'Tools' }, this.tools),
      h('div', { class: 'vt-pad-colours', role: 'radiogroup', 'aria-label': 'Colour' }, this.swatches),
      this.stepBtn);
    this.#off = kit.on('change', () => this.update());
    this.update();
  }

  update() {
    const kit = this.#kit, colour = kit.colourOf();
    for (const el of this.tools) {
      el.setAttribute('aria-checked', String(el.dataset.tool === kit.tool));
      el.dataset.colour = kit.colourOf(el.dataset.tool) ?? '';
    }
    for (const el of this.swatches) {
      el.setAttribute('aria-checked', String(el.dataset.colour === colour));
      el.disabled = !colour;
    }
    this.stepBtn.disabled = !kit.hasSteps();
    this.stepBtn.dataset.step = kit.stepOf();
    this.stepBtn.title = `Thickness: ${STEPS[kit.stepOf()].toLowerCase()}`;
    this.stepBtn.setAttribute('aria-label', this.stepBtn.title);
  }

  // What the stylesheet makes of each colour now, for the canvas.
  get colours() {
    const win = this.el.ownerDocument.defaultView;
    return Object.fromEntries(this.swatches.map(el => [el.dataset.colour, win.getComputedStyle(el).backgroundColor]));
  }

  dispose() { this.#off(); }
}
