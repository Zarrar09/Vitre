// An icon from someone's own SVG file (issue #59). The file itself is never put in the window:
// its shapes are read out of it, as names and numbers that are each checked, and those are drawn.
// Vitre draws its icons in one tone, so a colour is only there or not.
//
// A drawing is { box, shapes }: the viewBox, and a [tag, attributes] for each shape.

// These look at each character once, however long a value a file has: a pattern that can match in
// many ways, such as one for a list of whole numbers, could keep the window waiting for ever.
const LENGTH = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const NUMBERS = /^[\s\d.,e+-]+$/i;
const PATH = /^\s*M[\s\d.,e+\-MLHVCSQTAZ]*$/i;
const TRANSFORM = /^\s*(?:(?:matrix|translate|scale|rotate|skewX|skewY)\([\s\d.,e+-]+\)[\s,]*)+$/i;
const PAINT = /^(?:none|currentColor)$/;

const LENGTHS = names => Object.fromEntries(names.split(' ').map(name => [name, LENGTH]));
// What each shape is made of.
const SHAPES = {
  path: { d: PATH },
  circle: LENGTHS('cx cy r'),
  ellipse: LENGTHS('cx cy rx ry'),
  rect: LENGTHS('x y width height rx ry'),
  line: LENGTHS('x1 y1 x2 y2'),
  polyline: { points: NUMBERS },
  polygon: { points: NUMBERS },
};
// How it is painted. A shape takes these from the groups around it, all but the last two.
const LOOK = {
  fill: PAINT, stroke: PAINT, 'stroke-width': LENGTH, 'stroke-miterlimit': LENGTH, 'stroke-dasharray': NUMBERS,
  'stroke-linecap': /^(?:butt|round|square)$/, 'stroke-linejoin': /^(?:miter|round|bevel)$/, 'fill-rule': /^(?:nonzero|evenodd)$/,
  opacity: LENGTH, transform: TRANSFORM,
};

const MOST_SHAPES = 200, MOST_TEXT = 40_000;   // more is a picture, not an icon
export const LARGEST_FILE = 200_000;

// Tags that draw nothing, with all that is in them.
const SILENT = new Set(['title', 'desc', 'metadata', 'defs', 'style', 'script', 'clippath', 'namedview']);
const TAG = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[|\]\]>|<![^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const SPANS = [['<', '>'], ['<!--', '-->'], ['<?', '?>'], ['<style', '</style>']];   // what has to end
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const refuse = reason => Object.assign(new Error(reason), { reason });

// The drawing in an SVG file. Throws with a reason to show for one that will not do as an icon.
export function readSvg(text) {
  if (text.length > LARGEST_FILE) throw refuse('That file is too detailed for an icon');
  if (SPANS.some(([from, to]) => text.lastIndexOf(from) > text.lastIndexOf(to))) throw refuse('Part of that file is missing');
  const classes = classesOf(text);
  const shapes = [], open = [];
  let box = null, silent = 0;
  for (const [, closes, fullName, written = '', closed] of text.matchAll(TAG)) {
    if (!fullName) continue;
    const tag = fullName.replace(/^.*:/, '');
    if (closes) {
      if (silent) silent--;
      else open.pop();
      continue;
    }
    if (silent || SILENT.has(tag.toLowerCase())) { if (!closed) silent++; continue; }
    if (!box && tag !== 'svg') throw refuse('That file is not an SVG');
    const own = attributesOf(written, classes);
    if (!box) box = boxOf(own);
    const look = lookOf(own, open.at(-1));
    if (tag in SHAPES) shapes.push(...drawn(tag, own, look));
    else if (tag !== 'svg' && tag !== 'g' && tag !== 'a') throw refuse(`An icon cannot have <${tag}> in it. Turn it into paths first.`);
    if (!closed) open.push(look);
  }
  if (!box) throw refuse('That file is not an SVG');
  if (!shapes.length) throw refuse('There is nothing to draw in that file');
  const drawing = cleanDrawing({ box, shapes });
  if (!drawing) throw refuse('That file is too detailed for an icon');
  return drawing;
}

// A drawing that came from elsewhere, such as an icon pack, with only what may be in one, or null.
export function cleanDrawing(data) {
  if (!Array.isArray(data?.shapes) || !data.shapes.length || data.shapes.length > MOST_SHAPES || !isBox(data.box)) return null;
  const shapes = [];
  let length = 0;
  for (const shape of data.shapes) {
    const [tag, attributes] = Array.isArray(shape) ? shape : [];
    if (!Object.hasOwn(SHAPES, tag) || !attributes || typeof attributes !== 'object') return null;
    const allowed = { ...SHAPES[tag], ...LOOK }, kept = {};
    for (const [name, value] of Object.entries(attributes)) {
      if (typeof value !== 'string' || !Object.hasOwn(allowed, name) || !allowed[name].test(value)) return null;
      kept[name] = value;
      length += value.length;
    }
    shapes.push([tag, kept]);
  }
  return length > MOST_TEXT ? null : { box: data.box, shapes };
}

// The drawing as an SVG of its own, with more attributes for it as a whole. Every value in a
// drawing has been checked, so none needs escaping.
export function svgText({ box, shapes }, whole = {}) {
  const inside = shapes.map(([tag, attributes]) => `<${tag}${written(attributes)}/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"${written(whole)}>${inside.join('')}</svg>`;
}

const written = attributes => Object.entries(attributes).map(([name, value]) => ` ${name}="${value}"`).join('');

function isBox(box) {
  if (typeof box !== 'string' || !NUMBERS.test(box)) return false;
  const [, , width, height, ...more] = box.trim().split(/[\s,]+/).map(Number);
  return !more.length && width > 0 && height > 0;
}

function boxOf(own) {
  const box = own.viewBox ?? (own.width && own.height ? `0 0 ${parseFloat(own.width)} ${parseFloat(own.height)}` : null);
  if (!isBox(box)) throw refuse('That file does not say how large its picture is');
  return box.trim();
}

// The simple rules of a style sheet in the file, as Illustrator writes them: .cls-1{fill:none}
function classesOf(text) {
  const classes = new Map();
  for (const [, sheet] of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    for (const rule of sheet.split('}')) {
      const [names, rules = ''] = rule.split('{');
      for (const [, name] of names.matchAll(/\.([\w-]+)/g)) classes.set(name, { ...classes.get(name), ...declarations(rules) });
    }
  }
  return classes;
}

const declarations = rules => Object.fromEntries(rules.split(';').map(rule => rule.split(':').map(part => part.trim())).filter(pair => pair.length === 2));

// A tag's attributes, with those its class and style give it, which come first in SVG too.
function attributesOf(written, classes) {
  const own = Object.fromEntries([...written.matchAll(ATTRIBUTE)].map(([, name, double, single]) => [name, double ?? single]));
  return Object.assign(own, ...(own.class ?? '').split(/\s+/).map(name => classes.get(name)), declarations(own.style ?? ''));
}

// How a tag is painted, inside a group that is painted as around says.
function lookOf(own, around = {}) {
  const look = { ...around };
  for (const name of Object.keys(LOOK)) {
    let value = own[name]?.trim();
    if (!value || value === 'inherit') continue;
    if (name === 'fill' || name === 'stroke') value = /^(?:none|transparent)$/i.test(value) ? 'none' : 'currentColor';
    else if (name === 'opacity') value = String(+(Number(value) * Number(around.opacity ?? 1)).toFixed(3));
    else if (name === 'transform') value = [around.transform, value].filter(Boolean).join(' ');
    else value = value.replace(/px\b/g, '');
    if (!LOOK[name].test(value)) throw refuse(`An icon cannot have ${name}="${own[name].slice(0, 40)}" in it`);
    look[name] = value;
  }
  if (own.display === 'none' || own.visibility === 'hidden') look.hidden = true;
  return look;
}

// A shape as it is kept, or nothing for one that cannot be seen, such as an empty box around it.
function drawn(tag, own, { hidden, ...look }) {
  const isFilled = look.fill !== 'none' && tag !== 'line', isStroked = !!look.stroke && look.stroke !== 'none';
  if (hidden || (!isFilled && !isStroked) || Number(look.opacity) === 0) return [];
  if (look.fill === 'currentColor') delete look.fill;   // as every icon is
  if (!isStroked) for (const name of Object.keys(look)) if (name.startsWith('stroke')) delete look[name];
  const shape = {};
  for (const [name, allowed] of Object.entries(SHAPES[tag])) {
    const value = own[name]?.trim().replace(/px$/, '');
    if (!value) continue;
    if (!allowed.test(value)) throw refuse(`An icon cannot have ${name}="${value.slice(0, 40)}" in it`);
    shape[name] = value;
  }
  return Object.keys(shape).length ? [[tag, { ...shape, ...look }]] : [];
}
