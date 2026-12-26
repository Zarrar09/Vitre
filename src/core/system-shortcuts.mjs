// Shortcuts that never reach a program, or that people press for something else: the system has
// them. Vitre has none of these for its own (test/system-shortcuts.test.mjs), and the settings say
// so when somebody records one (issue #351).

import { normalize, parseCombo } from './hotkeys.mjs';

const KEPT = {
  win: ['Alt+Space', 'Alt+Tab', 'Alt+Shift+Tab', 'Alt+Escape', 'Alt+F4', 'Ctrl+Escape', 'Ctrl+Shift+Escape', 'Ctrl+Alt+Delete', 'Ctrl+Alt+Tab'],
  linux: ['Alt+Space', 'Alt+Tab', 'Alt+Shift+Tab', 'Alt+Escape', 'Alt+F2', 'Alt+F4', 'Ctrl+Alt+Delete', 'Ctrl+Alt+T', 'Ctrl+Alt+L'],
  mac: ['Meta+Space', 'Meta+Tab', 'Meta+Shift+Tab', 'Meta+Q', 'Meta+H', 'Meta+M', 'Ctrl+ArrowUp', 'Ctrl+ArrowDown', 'Ctrl+ArrowLeft', 'Ctrl+ArrowRight'],
};
const kept = Object.fromEntries(Object.entries(KEPT).map(([platform, combos]) => [platform, new Set(combos.map(combo => normalize(combo, platform)))]));

export function systemKeeps(combo, platform = 'linux') {
  const parts = parseCombo(combo, platform);
  if (!parts) return false;
  // The Windows key, and its like elsewhere, is the system's with whatever goes with it.
  return (platform !== 'mac' && parts.meta) || !!kept[platform]?.has(normalize(combo, platform));
}
