import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Settings, validate } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA, PAGES } from '../src/core/schema.mjs';
import { PICTURES } from '../src/ui/settings-pictures.mjs';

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
  assert.equal(s.set('appearance.accent', ''), '', 'the accent may be none');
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
  for (const [key, def] of Object.entries(SCHEMA)) {
    assert.ok(def.label, `${key} has a label`);
    assert.ok(validate(def, def.default).ok, `${key} default is valid`);
    for (const [v] of def.stops ?? []) assert.ok(validate(def, v).ok, `${key} stop ${v} is valid`);
  }
});

test('the settings pages show each setting once, and only real ones', () => {
  const seen = new Set();
  for (const page of PAGES) {
    assert.ok(page.id && page.label && page.icon, 'a page has an id, a label and an icon');
    assert.ok(page.about && PICTURES[page.id], `the tile of ${page.label} says what is on it and has a picture`);
    for (const group of page.groups) for (const key of group.keys ?? []) {
      assert.ok(SCHEMA[key], `${key} is a setting`);
      assert.ok(!SCHEMA[key].hidden, `${key} is not a hidden setting`);
      assert.ok(!seen.has(key), `${key} is on one page only`);
      seen.add(key);
    }
  }
  // The pages stay short: the point of the redesign. Only the shortcuts are a list to look things up in.
  const rowsOf = group => (group.chips ? 1 : group.keys?.length ?? 0);
  for (const page of PAGES) {
    const rows = page.groups.reduce((n, g) => n + rowsOf(g), 0);
    assert.ok(rows <= 9 || page.id === 'shortcuts', `${page.label} has ${rows} rows`);
    for (const group of page.groups) assert.ok(rowsOf(group) <= 5, `${page.label}, ${group.title} has ${rowsOf(group)} rows`);
  }
});

test('every key is on the page for shortcuts, and what explains a setting is one short line', () => {
  const { groups } = PAGES.find(page => page.id === 'shortcuts'), there = groups.flatMap(g => g.keys ?? []);
  for (const [key, def] of Object.entries(SCHEMA)) {
    if (def.type === 'hotkey') assert.ok(there.includes(key), `${key} is on it`);
    assert.ok((def.help ?? '').length <= 56, `${key} explains itself in ${def.help?.length} characters`);
  }
});

test('numbers snap to the step grid that starts at min and stay in range', () => {
  const def = { type: 'number', min: 0.05, max: 1, step: 0.1 };
  assert.equal(validate(def, 0.48).value, 0.45);
  assert.equal(validate(def, 1).value, 0.95);
  assert.equal(validate(def, 0).value, 0.05);
  assert.equal(validate({ type: 'number', min: 0, max: 10, step: 3 }, 10).value, 9);
});

test('a platform can have its own default', () => {
  const linux = new Settings(new MemoryPrefs(), SCHEMA, { platform: 'linux' });
  const win = new Settings(new MemoryPrefs(), SCHEMA, { platform: 'win' });
  assert.equal(linux.get('hotkeys.downloads'), 'Mod+Shift+Y');
  assert.equal(win.get('hotkeys.downloads'), 'Mod+J');
  assert.equal(linux.isDefault('hotkeys.downloads'), true);
  // Setting the platform default stores nothing, so it is still a default.
  const prefs = new MemoryPrefs();
  const s = new Settings(prefs, SCHEMA, { platform: 'linux' });
  s.set('hotkeys.downloads', 'Mod+Shift+Y');
  assert.equal(prefs.get('hotkeys.downloads'), undefined);
  s.set('hotkeys.downloads', 'Mod+J');
  assert.equal(prefs.get('hotkeys.downloads'), 'Mod+J');
});

test('one pref change emits one key event and one wildcard event', () => {
  const { s } = make();
  const seen = [];
  s.on('appearance.radius', v => seen.push(['key', v]));
  s.on('*', e => seen.push(['*', e.key, e.value]));
  s.set('appearance.radius', 20);
  assert.deepEqual(seen, [['key', 20], ['*', 'appearance.radius', 20]]);
});

test('a background photo is only ever a file name Vitre made, never a path or an address', () => {
  const def = SCHEMA['appearance.backgroundImage'];
  assert.equal(validate(def, 'background-1734567890123.jpg').value, 'background-1734567890123.jpg');
  assert.equal(validate(def, '').value, '');
  for (const bad of ['https://example.com/a.jpg', 'C:\\photos\\a.jpg', '../background-1.jpg', 'background-1.gif', 'background-1.jpg?x']) {
    assert.equal(validate(def, bad).ok, false, bad);
  }
  assert.equal(SCHEMA['appearance.background'].default, 'vitre');
  assert.equal(SCHEMA['appearance.transparency'].default, 'full', 'glass by default, whatever the system says');
});

test('what is tried on is seen everywhere and stored nowhere', () => {
  const { prefs, s: settings } = make(), told = [];
  settings.set('appearance.accent', '#ff375f');
  settings.on('*', ({ key, value }) => told.push([key, value]));
  settings.tryOn({ 'appearance.accent': '#30d158', 'notch.thickness': 140 });
  assert.equal(settings.get('appearance.accent'), '#30d158');
  assert.deepEqual(settings.export().values, { 'appearance.accent': '#ff375f' });
  assert.equal(prefs.get('notch.thickness'), undefined);
  // The next look takes the place of this one, and what stays the same is not told again.
  settings.tryOn({ 'notch.thickness': 140 });
  settings.tryOn();
  assert.equal(settings.get('notch.thickness'), settings.defaultOf('notch.thickness'));
  assert.deepEqual(told, [['appearance.accent', '#30d158'], ['notch.thickness', 140], ['appearance.accent', '#ff375f'], ['notch.thickness', 100]]);
  assert.throws(() => settings.tryOn({ 'notch.thickness': 'thick' }), TypeError);
});

test('what is set while it is tried on is kept, and told also when it was the same before', () => {
  const { s: settings } = make(), told = [];
  settings.tryOn({ 'appearance.iconPack': 'filled', 'notch.thickness': 140 });
  settings.on('appearance.iconPack', value => told.push(value));
  settings.set('appearance.iconPack', 'outline');
  assert.deepEqual(told, ['outline']);
  settings.set('appearance.iconPack', 'twotone');
  settings.tryOn();
  assert.equal(settings.get('appearance.iconPack'), 'twotone');
  assert.deepEqual(told, ['outline', 'twotone']);
});
