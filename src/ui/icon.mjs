// Vitre's own icons, drawn in the current text colour and in the pack that is chosen (issue #59).
// Which pack that is, and the icons of someone's own, are the same for the whole window, so they
// are kept here and not handed to everything that has an icon; icon-set.mjs sets them. An icon
// knows its name, so those already on screen are drawn again when they change.

import { ICONS, VIEWBOX } from './icons.mjs';
import { packDrawing } from '../core/icon-packs.mjs';
import { svgText } from '../core/svg-icon.mjs';

const SVG = 'http://www.w3.org/2000/svg';

export const ICON_NAMES = Object.keys(ICONS);

let sets = { box: VIEWBOX, outline: ICONS, filled: {} };
let look = { pack: 'outline', own: {} };
let drawings = new Map();   // name -> its drawing in this look

export function drawingOf(name) {
  let drawing = drawings.get(name);
  if (!drawing) drawings.set(name, drawing = look.own[name] ?? packDrawing(name, look.pack, sets));
  return drawing;
}

// Sized by CSS; 18px unless a surface says otherwise.
export function icon(name) {
  const svg = svgOf(drawingOf(name));
  svg.setAttribute('data-icon', name);
  return svg;
}

// An icon as it is in one pack, whatever is chosen, for the choice itself.
export function iconInPack(name, pack) { return svgOf(packDrawing(name, pack, sets)); }

// The icon as a CSS url(), to mask a colour with where Vitre does not make the element.
export function iconUrl(name) { return `url("data:image/svg+xml,${encodeURIComponent(svgText(drawingOf(name)))}")`; }

// The filled drawings, which most people never see, are read when first asked for.
export async function loadFilled() {
  const { FILLED } = await import('./icons-filled.mjs');
  sets = { ...sets, filled: FILLED };
}

// pack: one of PACKS, whose drawings are here. own: drawings by icon name.
export function setIcons({ pack, own }, doc) {
  look = { pack, own };
  drawings = new Map();
  for (const svg of doc.querySelectorAll('svg[data-icon]')) draw(svg, drawingOf(svg.getAttribute('data-icon')));
}

function svgOf(drawing) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'vt-svg');
  draw(svg, drawing);
  return svg;
}

function draw(svg, { box, shapes }) {
  svg.setAttribute('viewBox', box);
  svg.replaceChildren(...shapes.map(([tag, attributes]) => {
    const shape = document.createElementNS(SVG, tag);
    for (const name in attributes) shape.setAttribute(name, attributes[name]);
    return shape;
  }));
}
