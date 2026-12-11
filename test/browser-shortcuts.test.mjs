import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserShortcutFor } from '../src/core/browser-shortcuts.mjs';

test('Firefox shortcuts are found in any spelling of the combo', () => {
  assert.equal(browserShortcutFor('Mod+T', 'win'), 'New tab');
  assert.equal(browserShortcutFor('Ctrl+T', 'linux'), 'New tab');
  assert.equal(browserShortcutFor('Shift+Mod+T', 'mac'), 'Reopen closed tab');
  assert.equal(browserShortcutFor('Mod+,', 'mac'), 'Firefox settings');
  assert.equal(browserShortcutFor('Mod+,', 'win'), null);
  assert.equal(browserShortcutFor('Alt+Space', 'win'), null);
  assert.equal(browserShortcutFor('', 'win'), null);
});
