// Theme presets. A preset sets every appearance value, so switching is predictable.

export const PRESETS = {
  clear: { label: 'Clear', values: { 'appearance.theme': 'system', 'appearance.accent': '#0a84ff', 'appearance.blur': 22, 'appearance.opacity': 0.3, 'appearance.radius': 18, 'appearance.transparency': 'system' } },
  frost: { label: 'Frost', values: { 'appearance.theme': 'light', 'appearance.accent': '#64d2ff', 'appearance.blur': 42, 'appearance.opacity': 0.64, 'appearance.radius': 16, 'appearance.transparency': 'system' } },
  midnight: { label: 'Midnight', values: { 'appearance.theme': 'dark', 'appearance.accent': '#5e5ce6', 'appearance.blur': 32, 'appearance.opacity': 0.56, 'appearance.radius': 14, 'appearance.transparency': 'system' } },
  solid: { label: 'Solid', values: { 'appearance.theme': 'system', 'appearance.accent': '#0a84ff', 'appearance.blur': 0, 'appearance.opacity': 0.97, 'appearance.radius': 10, 'appearance.transparency': 'reduced' } },
};

export function applyPreset(settings, name) {
  const preset = PRESETS[name];
  if (!preset) throw new Error(`Unknown preset: ${name}`);
  for (const [k, v] of Object.entries(preset.values)) settings.set(k, v);
}

// Which preset matches the current appearance exactly, if any.
export function currentPreset(settings) {
  for (const [name, p] of Object.entries(PRESETS)) {
    if (Object.entries(p.values).every(([k, v]) => settings.get(k) === v)) return name;
  }
  return null;
}

// A theme to share: only appearance values.
export function exportTheme(settings) {
  const values = {};
  for (const k of Object.keys(settings.schema)) if (k.startsWith('appearance.')) values[k] = settings.get(k);
  return { vitre: 'theme', version: 1, values };
}

export function importTheme(settings, data) {
  const values = Object.fromEntries(Object.entries(data?.values ?? {}).filter(([k]) => k.startsWith('appearance.')));
  return settings.import({ values });
}
