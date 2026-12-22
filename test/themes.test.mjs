import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, applyPreset, currentPreset, exportTheme, importTheme } from '../src/core/themes.mjs';
import { Settings, validate } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

const make = () => new Settings(new MemoryPrefs(), SCHEMA);

test('every preset value is valid for the schema', () => {
  for (const p of Object.values(PRESETS)) {
    for (const [k, v] of Object.entries(p.values)) {
      assert.ok(SCHEMA[k], k);
      const r = validate(SCHEMA[k], v);
      assert.ok(r.ok && r.value === v, `${k}=${v}`);
    }
  }
});

test('Vitre comes with one of the presets, so there is a way back to it', () => {
  assert.equal(currentPreset(make()), 'clear');
});

test('applying a preset is detected as current', () => {
  const s = make();
  applyPreset(s, 'midnight');
  assert.equal(currentPreset(s), 'midnight');
  s.set('appearance.radius', 3);
  assert.equal(currentPreset(s), null);
  assert.throws(() => applyPreset(s, 'nope'));
});

test('theme export and import touch only appearance', () => {
  const a = make();
  applyPreset(a, 'frost');
  a.set('launcher.layout', 'list');
  const theme = exportTheme(a);
  assert.ok(Object.keys(theme.values).every(k => k.startsWith('appearance.')));
  const b = make();
  importTheme(b, { values: { ...theme.values, 'launcher.layout': 'list' } });
  assert.equal(currentPreset(b), 'frost');
  assert.equal(b.get('launcher.layout'), 'circle');
});

test('a preset keeps the accent and background the user picked', () => {
  const s = make();
  s.set('appearance.accent', '#ff9f0a');
  s.set('appearance.background', 'dusk');
  for (const name of Object.keys(PRESETS)) {
    applyPreset(s, name);
    assert.equal(s.get('appearance.accent'), '#ff9f0a', name);
    assert.equal(s.get('appearance.background'), 'dusk', name);
    assert.equal(currentPreset(s), name, `${name} is still recognised with a colour of the user's own`);
  }
});

test('the glass presets set the sidebar glass they are named for', () => {
  assert.equal(PRESETS.clear.values['appearance.sidebarGlass'], 'clear');
  assert.equal(PRESETS.frost.values['appearance.sidebarGlass'], 'frosted');
});
