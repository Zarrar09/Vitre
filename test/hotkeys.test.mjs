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
  hk.handleKeyDown(ev('Space', { altKey: true }));
  hk.handleKeyDown(ev('Space', { altKey: true, repeat: true }));
  assert.equal(hk.handleKeyUp(ev('KeyX', {}, 'x')), false);
  assert.equal(hk.handleKeyUp(ev('AltLeft', {}, 'Alt')), true);
  assert.deepEqual(log, ['down', 'up']);
});

test('conflicts are reported', () => {
  const { s, hk } = setup();
  hk.register('launcher', 'hotkeys.launcher');
  hk.register('sidebar', 'hotkeys.sidebar');
  assert.deepEqual(hk.conflicts(), []);
  s.set('hotkeys.sidebar', 'Alt+Space');
  assert.deepEqual(hk.conflicts(), [['Alt+Space', ['launcher', 'sidebar']]]);
  assert.equal(hk.conflictFor('Alt+Space', 'sidebar'), 'launcher');
  assert.equal(hk.conflictFor('Alt+Q'), null);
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
