import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Settings, validate } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA, SECTIONS } from '../src/core/schema.mjs';

const make = (prefs = new MemoryPrefs()) => ({ prefs, s: new Settings(prefs, SCHEMA) });

test('defaults come from the schema', () => {
  const { s } = make();
  assert.equal(s.get('launcher.layout'), 'circle');
  assert.equal(s.get('appearance.blur'), 28);
});

test('values are coerced and clamped', () => {
  const { s } = make();
  assert.equal(s.set('appearance.blur', '500'), 80);
  assert.equal(s.set('appearance.opacity', 0.333), 0.33);
  assert.equal(s.set('sidebar.autoHide', 'false'), false);
  assert.equal(s.set('appearance.accent', '#FF00AA'), '#ff00aa');
  assert.throws(() => s.set('launcher.layout', 'triangle'));
  assert.throws(() => s.set('appearance.accent', 'red'));
  assert.throws(() => s.set('hotkeys.launcher', 'Alt+Banana'));
  assert.throws(() => s.get('nope'));
});

test('bad stored values fall back to defaults', () => {
  const prefs = new MemoryPrefs();
  prefs.set('launcher.layout', 'triangle');
  const { s } = make(prefs);
  assert.equal(s.get('launcher.layout'), 'circle');
});

test('setting the default clears the pref', () => {
  const { s, prefs } = make();
  s.set('launcher.layout', 'list');
  assert.equal(prefs.get('launcher.layout'), 'list');
  s.set('launcher.layout', 'circle');
  assert.equal(prefs.get('launcher.layout'), undefined);
});

test('change events per key and for any key', () => {
  const { s } = make();
  const one = [], any = [];
  s.on('motion.mode', v => one.push(v));
  s.on('*', e => any.push(e.key));
  s.set('motion.mode', 'off');
  s.reset('motion.mode');
  assert.deepEqual(one, ['off', 'full']);
  assert.deepEqual(any, ['motion.mode', 'motion.mode']);
});

test('export holds only changed values and import validates', () => {
  const { s } = make();
  s.set('launcher.layout', 'list');
  s.set('appearance.radius', 8);
  const data = s.export();
  assert.deepEqual(data.values, { 'appearance.radius': 8, 'launcher.layout': 'list' });
  const { s: s2 } = make();
  const r = s2.import({ ...data, values: { ...data.values, 'evil.key': 1, 'motion.mode': 'warp' } });
  assert.deepEqual(r.applied.sort(), ['appearance.radius', 'launcher.layout']);
  assert.deepEqual(r.rejected.sort(), ['evil.key', 'motion.mode']);
  assert.equal(s2.get('launcher.layout'), 'list');
  assert.deepEqual(s2.import(null).rejected, ['<root>']);
});

test('migrations run once in order', () => {
  const prefs = new MemoryPrefs();
  prefs.set('schemaVersion', 1);
  prefs.set('launcher.shape', 'ring');
  const order = [];
  new Settings(prefs, SCHEMA, {
    version: 3,
    migrations: [
      { version: 3, migrate: () => order.push(3) },
      { version: 2, migrate: api => { order.push(2); if (api.get('launcher.shape') === 'ring') api.set('launcher.layout', 'circle'); api.remove('launcher.shape'); } },
    ],
  });
  assert.deepEqual(order, [2, 3]);
  assert.equal(prefs.get('schemaVersion'), 3);
  assert.equal(prefs.get('launcher.shape'), undefined);
});

test('schema entries are well formed', () => {
  const sections = new Set(SECTIONS.map(([id]) => id));
  for (const [key, def] of Object.entries(SCHEMA)) {
    assert.ok(sections.has(key.split('.')[0]), `${key} has a known section`);
    assert.ok(def.label, `${key} has a label`);
    assert.ok(validate(def, def.default).ok, `${key} default is valid`);
  }
});
