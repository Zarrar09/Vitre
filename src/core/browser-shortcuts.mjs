// Shortcuts Firefox already uses, so the settings page can say when a new Vitre shortcut
// takes one over. Vitre's shortcuts win while it runs, which is fine when the user chose
// it, but they should know what they are giving up.

import { normalize } from './hotkeys.mjs';

const COMMON = {
  'Mod+T': 'New tab',
  'Mod+W': 'Close tab',
  'Mod+Shift+T': 'Reopen closed tab',
  'Mod+N': 'New window',
  'Mod+Shift+N': 'Reopen closed window',
  'Mod+Shift+P': 'New private window',
  'Mod+L': 'Focus the address bar',
  'Mod+K': 'Web search',
  'Mod+R': 'Reload',
  'Mod+Shift+R': 'Reload without cache',
  'Mod+F': 'Find in page',
  'Mod+G': 'Find again',
  'Mod+D': 'Bookmark this page',
  'Mod+Shift+D': 'Bookmark all tabs',
  'Mod+Shift+O': 'Bookmarks library',
  'Mod+H': 'History sidebar',
  'Mod+P': 'Print',
  'Mod+S': 'Save page',
  'Mod+O': 'Open file',
  'Mod+U': 'Page source',
  'Mod+Shift+I': 'Developer tools',
  'Mod+Shift+K': 'Web console',
  'Mod+Shift+C': 'Inspector',
  'Mod+Shift+E': 'Network monitor',
  'Mod+Shift+M': 'Responsive design mode',
  'Mod+Shift+Delete': 'Clear recent history',
  'Mod+Tab': 'Next tab',
  'Mod+Shift+Tab': 'Previous tab',
  'Mod+=': 'Zoom in',
  'Mod+-': 'Zoom out',
  'Mod+0': 'Reset zoom',
  'Mod+1': 'First tab', 'Mod+2': 'Tab 2', 'Mod+3': 'Tab 3', 'Mod+4': 'Tab 4',
  'Mod+5': 'Tab 5', 'Mod+6': 'Tab 6', 'Mod+7': 'Tab 7', 'Mod+8': 'Tab 8', 'Mod+9': 'Last tab',
  'Alt+ArrowLeft': 'Back',
  'Alt+ArrowRight': 'Forward',
  'F1': 'Help',
  'F3': 'Find again',
  'F5': 'Reload',
  'F6': 'Go to the address bar, the tabs and the page',
  'F7': 'Caret browsing',
  'F11': 'Full screen',
  'F12': 'Developer tools',
};

const BY_PLATFORM = {
  mac: { 'Mod+Q': 'Quit', 'Mod+M': 'Minimise', 'Mod+,': 'Firefox settings', 'Mod+[': 'Back', 'Mod+]': 'Forward', 'Mod+Shift+H': 'History library', 'Mod+J': 'Downloads' },
  win: { 'Mod+E': 'Web search', 'Mod+J': 'Downloads', 'Mod+B': 'Bookmarks sidebar', 'Mod+Shift+H': 'History library', 'Mod+Shift+B': 'Bookmarks toolbar' },
  linux: { 'Mod+Q': 'Quit', 'Mod+E': 'Web search', 'Mod+Shift+Y': 'Downloads', 'Mod+B': 'Bookmarks sidebar', 'Mod+Shift+H': 'History library', 'Mod+Shift+B': 'Bookmarks toolbar' },
};

const cache = new Map();

function table(platform) {
  let cached = cache.get(platform);
  if (!cached) {
    cached = new Map();
    for (const [combo, label] of Object.entries({ ...COMMON, ...BY_PLATFORM[platform] })) cached.set(normalize(combo, platform), label);
    cache.set(platform, cached);
  }
  return cached;
}

// What Firefox does with this combo on this platform, or null.
export function browserShortcutFor(combo, platform = 'linux') {
  const normal = normalize(combo, platform);
  return normal ? table(platform).get(normal) ?? null : null;
}
