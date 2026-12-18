// Every Vitre setting. The settings page is generated from this table,
// so a new entry here gets a control with no extra code.

export const SCHEMA_VERSION = 1;

export const SECTIONS = [
  ['appearance', 'Appearance'],
  ['layout', 'Layout'],
  ['motion', 'Motion'],
  ['sidebar', 'Sidebar'],
  ['launcher', 'Tab launcher'],
  ['search', 'Search'],
  ['tabs', 'Tabs'],
  ['memory', 'Memory'],
  ['hotkeys', 'Shortcuts'],
  ['updates', 'Updates'],
];

export const SCHEMA = {
  'appearance.theme': { type: 'enum', values: ['system', 'light', 'dark'], default: 'system', label: 'Theme' },
  'appearance.accent': { type: 'color', default: '', none: true, label: 'Accent colour', help: 'None keeps Vitre to greys, white and black, so the wallpaper and the sites bring the colour.' },
  'appearance.sidebarGlass': { type: 'enum', values: ['clear', 'frosted'], default: 'clear', label: 'Sidebar glass', help: 'Clear lets the apps behind the window show through, sharp. Frosted blurs them. Where the system cannot do either, the window is solid.' },
  'appearance.tint': { type: 'enum', values: ['none', 'light', 'dark'], default: 'none', label: 'Tint', help: 'A light or dark veil on the glass, for busy backgrounds.' },
  'appearance.blur': { type: 'number', min: 0, max: 80, step: 1, default: 28, unit: 'px', label: 'Glass blur' },
  'appearance.opacity': { type: 'number', min: 0.05, max: 1, step: 0.01, default: 0.52, label: 'Glass opacity' },
  'appearance.radius': { type: 'number', min: 0, max: 32, step: 1, default: 16, unit: 'px', label: 'Corner radius' },
  'appearance.transparency': { type: 'enum', values: ['system', 'full', 'reduced'], default: 'system', label: 'Transparency', help: 'Reduced uses solid surfaces with no blur.' },

  'layout.addressBar': { type: 'enum', values: ['auto hide', 'keyboard only', 'always'], default: 'auto hide', label: 'Address bar', help: 'Auto hide keeps the page full height until Ctrl+L, Alt+D, F6 or the top edge brings the bar in. Keyboard only leaves out the top edge. Always keeps a toolbar.' },
  'layout.addressBarPosition': { type: 'enum', values: ['top', 'centre', 'bottom'], default: 'top', label: 'Address bar position', help: 'Where the hidden address bar comes in.' },

  'motion.mode': { type: 'enum', values: ['full', 'reduced', 'off'], default: 'full', label: 'Animations', help: 'The system reduced motion setting is always respected.' },
  'motion.speed': { type: 'number', min: 0.5, max: 2, step: 0.1, default: 1, unit: 'x', label: 'Animation speed' },

  'sidebar.autoHide': { type: 'boolean', default: true, label: 'Hide to a notch', help: 'Collapse the sidebar to a small notch when the pointer leaves it.' },
  'sidebar.hideDelay': { type: 'number', min: 0, max: 3000, step: 50, default: 450, unit: 'ms', label: 'Hide delay' },
  'sidebar.revealOnEdge': { type: 'boolean', default: true, label: 'Reveal at screen edge', help: 'Push the pointer against the left edge to show the sidebar.' },
  'sidebar.side': { type: 'enum', values: ['left', 'right'], default: 'left', label: 'Side' },
  'sidebar.width': { type: 'number', min: 200, max: 480, step: 4, default: 252, unit: 'px', label: 'Width' },
  'sidebar.notchSize': { type: 'enum', values: ['small', 'medium', 'large'], default: 'small', label: 'Notch size' },
  'sidebar.bookmarks': { type: 'boolean', default: false, label: 'Show bookmarks', help: 'A bookmarks section below the tabs. The bookmark button at the foot of the sidebar shows and hides it too.' },
  'sidebar.bookmarksFolder': { type: 'enum', values: ['toolbar', 'menu', 'other'], default: 'toolbar', label: 'Bookmarks folder', help: 'Which bookmarks folder the section shows.' },
  // Set by the section's own heading, so it is not on the settings page.
  'sidebar.bookmarksFolded': { type: 'boolean', default: false, hidden: true, label: 'Fold the bookmarks section' },

  'search.layout': { type: 'enum', values: ['grid', 'list'], default: 'grid', label: 'Layout', help: 'Grid shows large tiles, like an app launcher.' },

  'launcher.layout': { type: 'enum', values: ['circle', 'ring', 'list', 'cards'], default: 'circle', label: 'Layout', help: 'Ring packs the tabs close as icons only. Cards shows a stack of page previews.' },
  'launcher.trigger': { type: 'enum', values: ['toggle', 'hold'], default: 'toggle', label: 'Trigger', help: 'Hold: release the shortcut to switch to the highlighted tab.' },
  'launcher.radius': { type: 'number', min: 90, max: 320, step: 5, default: 150, unit: 'px', label: 'Circle radius' },
  'launcher.perRing': { type: 'number', min: 4, max: 16, step: 1, default: 10, label: 'Tabs per ring' },
  'launcher.maxItems': { type: 'number', min: 4, max: 40, step: 1, default: 24, label: 'Most tabs shown' },
  'launcher.droplet': { type: 'boolean', default: true, label: 'Droplet animation', help: 'Tabs flow out of the cursor and merge back like water.' },
  'launcher.dropletSpeed': { type: 'number', min: 0.5, max: 2, step: 0.1, default: 1, unit: 'x', label: 'Droplet speed' },

  'tabs.ctrlTabOrder': { type: 'enum', values: ['recent', 'firefox'], default: 'recent', label: 'Ctrl+Tab order', help: 'Recent: hold Ctrl and press Tab to step through tabs, most recently used first. Firefox: leave Ctrl+Tab to Firefox.' },
  'hotkeys.switchTabs': { type: 'hotkey', default: 'Ctrl+Tab', label: 'Switch to recent tab', help: 'Hold the modifier and press again to step on. Add Shift to go back.' },

  'memory.unload': { type: 'boolean', default: true, label: 'Unload idle tabs' },
  'memory.unloadAfter': { type: 'number', min: 1, max: 240, step: 1, default: 20, unit: 'min', label: 'Unload after' },
  'memory.maxLoaded': { type: 'number', min: 0, max: 100, step: 1, default: 10, label: 'Most loaded tabs', help: '0 means no limit.' },
  'memory.protectPinned': { type: 'boolean', default: true, label: 'Keep pinned tabs loaded' },

  // GNOME and KDE both keep Alt+Space for themselves (window menu, KRunner), so Linux gets another default.
  'hotkeys.launcher': { type: 'hotkey', default: 'Alt+Space', defaults: { linux: 'Ctrl+Alt+Space' }, label: 'Open tab launcher' },
  'hotkeys.search': { type: 'hotkey', default: 'Mod+Shift+F', label: 'Search tabs, bookmarks and history' },
  'hotkeys.sidebar': { type: 'hotkey', default: 'Mod+B', label: 'Show or hide sidebar' },
  'hotkeys.settings': { type: 'hotkey', default: 'Mod+,', label: 'Open Vitre settings' },
  'hotkeys.unloadTab': { type: 'hotkey', default: 'Mod+Shift+U', label: 'Unload current tab' },

  'updates.check': { type: 'boolean', default: true, label: 'Tell me about new releases', help: 'Once a day Vitre asks GitHub for the latest release. When this is off, Vitre makes no request.' },
};

export const MIGRATIONS = [];
