import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemKeeps } from '../src/core/system-shortcuts.mjs';
import { normalize } from '../src/core/hotkeys.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

const PLATFORMS = ['win', 'linux', 'mac'];
const defaults = platform => Object.entries(SCHEMA).filter(([, def]) => def.type === 'hotkey').map(([key, def]) => [key, def.defaults?.[platform] ?? def.default]);

test('what the system keeps is known however it is written', () => {
  assert.equal(systemKeeps('Alt+Space', 'win'), true);
  assert.equal(systemKeeps('Shift+Alt+Tab', 'win'), true);
  assert.equal(systemKeeps('Meta+E', 'win'), true, 'the Windows key, with anything');
  assert.equal(systemKeeps('Mod+Q', 'mac'), true);
  assert.equal(systemKeeps('Mod+E', 'mac'), false);
  assert.equal(systemKeeps('Alt+Q', 'win'), false);
  assert.equal(systemKeeps('', 'win'), false);
});

test('no shortcut of Vitre is one that the system keeps, and no two are the same (issue #351)', () => {
  for (const platform of PLATFORMS) {
    const combos = defaults(platform);
    assert.deepEqual(combos.filter(([, combo]) => systemKeeps(combo, platform)), [], platform);
    assert.equal(new Set(combos.map(([, combo]) => normalize(combo, platform))).size, combos.length, platform);
  }
});
