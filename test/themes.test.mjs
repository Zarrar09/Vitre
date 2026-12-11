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
