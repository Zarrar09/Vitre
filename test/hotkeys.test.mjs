import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCombo, comboFromEvent, matches, normalize, formatCombo, Hotkeys } from '../src/core/hotkeys.mjs';
import { Settings } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

const ev = (code, mods = {}, key = '') => ({
  code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false,
  preventDefault() { this.prevented = true; }, stopPropagation() {}, ...mods,
});

test('Mod maps to Cmd on mac and Ctrl elsewhere', () => {
  assert.equal(parseCombo('Mod+B', 'mac').meta, true);
  assert.equal(parseCombo('Mod+B', 'win').ctrl, true);
  assert.equal(parseCombo('Banana+B'), null);
  assert.equal(parseCombo(''), null);
});

test('events become canonical combos', () => {
  assert.equal(comboFromEvent(ev('Space', { altKey: true }, ' '), 'win'), 'Alt+Space');
  assert.equal(comboFromEvent(ev('KeyU', { metaKey: true, shiftKey: true }, 'U'), 'mac'), 'Mod+Shift+U');
  assert.equal(comboFromEvent(ev('Comma', { ctrlKey: true }, ','), 'linux'), 'Mod+,');
  assert.equal(comboFromEvent(ev('AltLeft', { altKey: true }, 'Alt'), 'linux'), null);
});

test('matching uses the physical key so Alt layouts work', () => {
  const c = parseCombo('Alt+K', 'mac');
  assert.equal(matches(ev('KeyK', { altKey: true }, '\u02da'), c), true);
  assert.equal(matches(ev('KeyK', { altKey: true, shiftKey: true }, 'K'), c), false);
});

test('a letter is the key that has it printed on it, whatever the layout', () => {
  const q = parseCombo('Alt+Q', 'win'), comma = parseCombo('Mod+,', 'win'), one = parseCombo('Alt+1', 'win');
  assert.equal(matches(ev('KeyA', { altKey: true }, 'q'), q), true, 'French');
  assert.equal(matches(ev('KeyQ', { altKey: true }, 'a'), q), false);
  assert.equal(matches(ev('KeyM', { ctrlKey: true }, ','), comma), true, 'French');
  assert.equal(matches(ev('Digit1', { altKey: true }, '&'), one), true, 'French');
  assert.equal(matches(ev('KeyQ', { altKey: true }, '\u0637'), q), true, 'Urdu has no Q: its place');
  assert.equal(matches(ev('Comma', { ctrlKey: true }, '\u060c'), comma), true, 'nor a comma');
});

test('normalize and format', () => {
  assert.equal(normalize('Shift+Mod+u', 'win'), normalize('Mod+Shift+U', 'win'));
  assert.equal(formatCombo('Mod+Shift+U', 'mac'), '\u2318\u21e7U');
  assert.equal(formatCombo('Mod+B', 'win'), 'Ctrl+B');
  assert.equal(formatCombo('Alt+Shift+ArrowLeft', 'win'), 'Alt+Shift+Left', 'as it is on the key');
});

function setup(platform = 'win') {
  const s = new Settings(new MemoryPrefs(), SCHEMA, { platform });
  return { s, hk: new Hotkeys({ settings: s, platform }) };
}

test('registry runs actions and reads live settings', () => {
  const { s, hk } = setup();
  let n = 0;
  hk.register('sidebar', 'hotkeys.sidebar', { onDown: () => n++ });
  const e = ev('KeyB', { ctrlKey: true });
  assert.equal(hk.handleKeyDown(e), true);
  assert.equal(e.prevented, true);
  s.set('hotkeys.sidebar', 'Alt+S');
  assert.equal(hk.handleKeyDown(ev('KeyB', { ctrlKey: true })), false);
  hk.handleKeyDown(ev('KeyS', { altKey: true }));
  assert.equal(n, 2);
});

test('hold mode fires onRelease when the modifier goes up', () => {
  const { hk } = setup();
  const log = [];
  hk.register('launcher', 'hotkeys.launcher', { onDown: () => log.push('down'), onRelease: () => log.push('up') });
  hk.handleKeyDown(ev('KeyQ', { altKey: true }, 'q'));
  hk.handleKeyDown(ev('KeyQ', { altKey: true, repeat: true }, 'q'));
  assert.equal(hk.handleKeyUp(ev('KeyX', {}, 'x')), false);
  assert.equal(hk.handleKeyUp(ev('AltLeft', {}, 'Alt')), true);
  assert.deepEqual(log, ['down', 'up']);
});

test('conflicts are reported', () => {
  const { s, hk } = setup();
  hk.register('launcher', 'hotkeys.launcher');
  hk.register('sidebar', 'hotkeys.sidebar');
  assert.deepEqual(hk.conflicts(), []);
  s.set('hotkeys.sidebar', 'Alt+Q');
  assert.deepEqual(hk.conflicts(), [['Alt+Q', ['launcher', 'sidebar']]]);
  assert.equal(hk.conflictFor('Alt+Q', 'sidebar'), 'launcher');
  assert.equal(hk.conflictFor('Alt+J'), null);
});

test('suspend stops actions until resumed', () => {
  const { hk } = setup();
  let n = 0;
  hk.register('sidebar', 'hotkeys.sidebar', { onDown: () => n++ });
  hk.suspend();
  assert.equal(hk.handleKeyDown(ev('KeyB', { ctrlKey: true })), false);
  hk.resume();
  assert.equal(hk.handleKeyDown(ev('KeyB', { ctrlKey: true })), true);
  assert.equal(n, 1);
});

test('a held combo steps on repeats and Shift, and releases only with its modifier', () => {
  const { s, hk } = setup();
  const log = [];
  let on = true;
  hk.register('switchTabs', 'hotkeys.switchTabs', {
    hold: true,
    when: () => on,
    onDown: e => log.push(e.shiftKey ? 'back' : 'next'),
    onRelease: () => log.push('up'),
  });
  assert.equal(s.get('hotkeys.switchTabs'), 'Ctrl+Tab');
  hk.handleKeyDown(ev('Tab', { ctrlKey: true }, 'Tab'));
  assert.equal(hk.handleKeyUp(ev('Tab', { ctrlKey: true }, 'Tab')), false);
  hk.handleKeyDown(ev('Tab', { ctrlKey: true, repeat: true }, 'Tab'));
  hk.handleKeyDown(ev('Tab', { ctrlKey: true, shiftKey: true }, 'Tab'));
  assert.equal(hk.handleKeyUp(ev('ShiftLeft', { ctrlKey: true }, 'Shift')), false);
  assert.equal(hk.handleKeyUp(ev('ControlLeft', {}, 'Control')), true);
  assert.deepEqual(log, ['next', 'next', 'back', 'up']);
  on = false;
  const e = ev('Tab', { ctrlKey: true }, 'Tab');
  assert.equal(hk.handleKeyDown(e), false);
  assert.equal(e.prevented, undefined);
});
