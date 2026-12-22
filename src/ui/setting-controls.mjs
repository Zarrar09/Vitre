// The control for a setting, by its type. The settings page has one in each row, and the welcome
// uses some of them. Each gives { el, update(value) }, and changes the setting itself.

import { h } from './dom.mjs';

const SWATCHES = ['', '#0a84ff', '#5e5ce6', '#bf5af2', '#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#8e8e93'];
const MOST_SEGMENTS = 5;    // more choices than these are a list that opens

const capital = v => v[0].toUpperCase() + v.slice(1);

// One of a few, side by side. choices: [[value, label]].
export function segments({ id, label, choices, pick }) {
  const inputs = choices.map(([value], i) => h('input', { type: 'radio', name: `${id}-group`, value: String(value), id: i === 0 ? id : null, onchange: () => pick(value) }));
  const el = h('div', { class: 'vt-st-segmented', role: 'radiogroup', 'aria-label': label },
    ...choices.map(([, text], i) => h('label', { class: 'vt-st-seg' }, inputs[i], h('span', { text }))));
  return { el, update: value => { for (const input of inputs) input.checked = input.value === String(value); } };
}

export function toggle({ id = null, label = null, pick }) {
  const el = h('input', { id, type: 'checkbox', role: 'switch', class: 'vt-st-switch', 'aria-label': label, onchange: e => pick(e.target.checked) });
  return { el, update: on => { el.checked = on; } };
}

function range({ id, def, pick }) {
  const out = h('output', { class: 'vt-st-value', for: id });
  const input = h('input', { id, type: 'range', min: def.min, max: def.max, step: def.step ?? 1, oninput: e => pick(Number(e.target.value)) });
  return { el: h('div', { class: 'vt-st-range' }, input, out), update: v => { input.value = v; out.textContent = `${v}${def.unit ? ` ${def.unit}` : ''}`; } };
}

function dropdown({ id, choices, pick }) {
  const el = h('select', { id, class: 'vt-st-select', onchange: e => pick(e.target.value) }, ...choices.map(([value, text]) => h('option', { value, text })));
  return { el, update: v => { el.value = v; } };
}

function colours({ id, def, pick }) {
  const input = h('input', { id, type: 'color', class: 'vt-st-color', oninput: e => pick(e.target.value) });
  const swatches = (def.none ? SWATCHES : SWATCHES.filter(Boolean)).map(c => h('button', {
    class: c ? 'vt-st-swatch' : 'vt-st-swatch vt-st-swatch-none', type: 'button', style: c ? { background: c } : null,
    title: c || 'None', 'aria-label': c ? `Use ${c}` : 'No colour', 'data-value': c, onclick: () => pick(c),
  }));
  return { el: h('div', { class: 'vt-st-colors' }, ...swatches, input), update: v => { if (v) input.value = v; for (const b of swatches) b.classList.toggle('vt-on', b.dataset.value === v); } };
}

function words({ id, pick }) {
  const el = h('input', { id, type: 'text', onchange: e => pick(e.target.value) });
  return { el, update: v => { el.value = v; } };
}

const CONTROLS = {
  boolean: toggle,
  number: ({ id, def, pick }) => (def.stops ? segments({ id, label: def.label, choices: def.stops, pick }) : range({ id, def, pick })),
  enum: ({ id, def, pick }) => {
    const choices = def.values.map(v => [v, def.names?.[v] ?? capital(v)]);
    return choices.length > MOST_SEGMENTS ? dropdown({ id, choices, pick }) : segments({ id, label: def.label, choices, pick });
  },
  color: colours,
};

// id: for the label of its row.
export function settingControl(settings, key, id) {
  const def = settings.schema[key];
  return (CONTROLS[def.type] ?? words)({ id, def, pick: value => settings.set(key, value) });
}
