// Every Vitre setting. The settings page is generated from this table,
// so a new entry here gets a control with no extra code.

import { BACKGROUNDS } from './backgrounds.mjs';
import { GAP, PLACE } from './notch-place.mjs';
import { PICTURE } from './profile-picture.mjs';
import { PET_NAMES } from './pet.mjs';
import { CURSOR_NAMES, CURSOR_SIZES } from './cursors.mjs';
import { COLOUR_SETTINGS } from './part-colours.mjs';
import { PACKS } from './icon-packs.mjs';
import { DEFAULT_ITEMS } from './top-bar.mjs';

export const SCHEMA_VERSION = 1;

// The settings page: short pages, each a few groups of rows, with what its tile says about it
// and a picture for that tile in src/ui/settings-pictures.mjs. A setting on no page is
// still a setting (presets, settings files and the code use it), just not one to show:
// fine tuning such as blur strength, hide delay or launcher geometry is designed, not asked.
export const PAGES = [
  { id: 'appearance', label: 'Appearance', icon: 'appearance', about: 'Theme, colours, glass, icons', groups: [
    { presets: true },
    { keys: ['appearance.theme', 'appearance.accent', 'appearance.siteIcons', 'appearance.radius'] },
    { title: 'Background', background: true },
    { title: 'Glass', keys: ['appearance.sidebarGlass', 'appearance.lens', 'appearance.tint', 'appearance.transparency'] },
    { title: 'Cursor', cursors: true },
  ] },
  { id: 'layout', label: 'Layout', icon: 'sidebar', about: 'Sidebar, address bar, top bar', groups: [
    { title: 'Sidebar', keys: ['sidebar.autoHide', 'sidebar.revealOnEdge', 'sidebar.side', 'sidebar.width', 'profile.picture'] },
    { title: 'Address bar', keys: ['layout.addressBar', 'layout.addressBarPosition'] },
    { title: 'Top bar', topBar: true, keys: ['layout.topBar'] },
    { title: 'Bookmarks', keys: ['sidebar.bookmarksFolder'] },
  ] },
  { id: 'notch', label: 'Notch', icon: 'apps', about: 'Place, shape, clock, pet', groups: [
    { keys: ['sidebar.notch', 'sidebar.keepNotch'] },
    { title: 'Place and shape', notchPicture: true, keys: ['notch.thickness', 'sidebar.notchSize', 'notch.roundness'] },
    { title: 'On the notch', chips: true, keys: ['notch.pins', 'notch.alerts', 'notch.downloads', 'notch.extensions', 'notch.timer', 'notch.stopwatch', 'notch.clock', 'notch.note'] },
    { title: 'Clock', keys: ['notch.clockFace', 'notch.clockZone'] },
    { title: 'Pet', pets: true },
  ] },
  { id: 'tabs', label: 'Tabs', icon: 'tabs', about: 'Switching, launcher, memory', groups: [
    { title: 'Switching', keys: ['tabs.ctrlTabOrder', 'tabs.ctrlTabSpaces'] },
    { title: 'Tab launcher', keys: ['launcher.layout', 'launcher.trigger'] },
    { title: 'Memory', keys: ['memory.unload', 'memory.unloadAfter', 'memory.protectPinned'] },
  ] },
  { id: 'split', label: 'Windows', icon: 'split', about: 'Pages side by side, full screen', groups: [
    { title: 'Pages side by side', keys: ['tabs.tileFollow', 'tabs.tileMoveKeys'] },
    { title: 'New windows', keys: ['layout.openFullScreen'] },
  ] },
  { id: 'motion', label: 'Animations', icon: 'motion', about: 'How much moves, and what', groups: [
    { keys: ['motion.mode', 'motion.speed'] },
    { title: 'What moves', keys: ['motion.tabs', 'motion.screenshots', 'motion.downloads', 'motion.looks', 'launcher.droplet'] },
  ] },
  // Every key is here and on no other page, so that there is one place to look for one.
  { id: 'shortcuts', label: 'Shortcuts', icon: 'keyboard', about: 'Every key, and your own', groups: [
    { title: 'Getting around', keys: ['hotkeys.sidebar', 'hotkeys.launcher', 'hotkeys.switchTabs', 'hotkeys.search', 'hotkeys.settings'] },
    { title: 'Pages side by side', keys: ['hotkeys.split', 'hotkeys.nextTile', 'hotkeys.leaveSplit'] },
    { title: 'Notch and spaces', keys: ['hotkeys.notchPin', 'notch.jumpKeys', 'hotkeys.nextSpace', 'hotkeys.previousSpace'] },
    { title: 'Open', keys: ['hotkeys.pad', 'hotkeys.bookmarks', 'hotkeys.history', 'hotkeys.downloads', 'hotkeys.unloadTab'] },
    { browserKeys: true },
  ] },
  { id: 'about', label: 'About', icon: 'info', about: 'Updates, import, reset', groups: [
    { newest: true, keys: ['updates.check'] },
    { title: 'First steps', start: true },
    { title: 'Files and reset', files: true },
    { title: 'Built with', credits: true },
  ] },
];

export const SCHEMA = {
  'appearance.theme': { type: 'enum', values: ['system', 'light', 'dark'], default: 'system', label: 'Theme' },
  'appearance.accent': { type: 'color', default: '#5e5ce6', none: true, panel: 'colours', label: 'Accent colour', help: 'Marks what is chosen.' },
  // Those of each part, chosen in a panel that the accent's row opens (colour-panel.mjs).
  ...COLOUR_SETTINGS,
  'appearance.siteIcons': { type: 'enum', values: ['clear', 'colour'], default: 'clear', panel: 'icons', label: 'Site icons', help: 'One tone, or their own colours.' },
  // Chosen in the panel that the row above opens (icon-panel.mjs).
  'appearance.iconPack': { type: 'enum', values: Object.keys(PACKS), names: PACKS, default: 'outline', label: 'Icon pack' },
  'appearance.sidebarGlass': { type: 'enum', values: ['clear', 'frosted'], default: 'clear', label: 'Glass', help: 'What is behind it, sharp or blurred.' },
  // What Vitre paints behind its glass (issue #100). The window is never see-through.
  'appearance.background': { type: 'enum', values: BACKGROUNDS, default: 'vitre', label: 'Background' },
  'appearance.backgroundColor': { type: 'color', default: '#44506b', label: 'Background colour' },
  // The photo's file name in the profile, never a path or an address, so nothing is loaded
  // from elsewhere (FirefoxFiles.pickImage copies the photo in).
  'appearance.backgroundImage': { type: 'string', default: '', pattern: /^background-\d+\.(jpg|png|webp|avif)$/, maxLength: 64, label: 'Background photo' },
  'appearance.tint': { type: 'enum', values: ['none', 'light', 'dark'], default: 'none', label: 'Tint', help: 'Calms a busy background.' },
  'appearance.lens': { type: 'boolean', default: true, label: 'Liquid edges', help: 'Light bends at the edges of the glass.' },
  'appearance.blur': { type: 'number', min: 0, max: 80, step: 1, default: 28, unit: 'px', label: 'Glass blur' },
  'appearance.opacity': { type: 'number', min: 0.05, max: 1, step: 0.01, default: 0.52, label: 'Glass opacity' },
  'appearance.radius': { type: 'number', min: 0, max: 24, step: 1, default: 16, unit: 'px', label: 'Corners', stops: [[4, 'Sharp'], [10, 'Soft'], [16, 'Round']] },
  'appearance.transparency': { type: 'enum', values: ['system', 'full', 'reduced'], default: 'full', label: 'Transparency', help: 'Reduced makes everything solid.' },

  // Drawn by the system from src/ui/cursor-looks.mjs, where the host can (issue #168).
  'appearance.cursor': { type: 'enum', values: Object.keys(CURSOR_NAMES), names: CURSOR_NAMES, default: 'system', label: 'Cursor' },
  'appearance.cursorSize': { type: 'enum', values: Object.keys(CURSOR_SIZES), default: 'normal', label: 'Cursor size' },

  // Yours, not part of the look, so a shared theme leaves it out.
  'profile.picture': { type: 'string', control: 'picture', default: '', pattern: PICTURE, maxLength: 40, label: 'Your picture', help: 'An emoji, your initials or a photo.' },

  'layout.addressBar': { type: 'enum', values: ['auto hide', 'keyboard only', 'always'], default: 'auto hide', label: 'Show', help: 'Hidden, Ctrl+L or the top edge brings it.' },
  'layout.addressBarPosition': { type: 'enum', values: ['top', 'centre', 'bottom'], default: 'top', label: 'Position' },

  'layout.topBar': { type: 'enum', values: ['off', 'auto hide', 'always'], default: 'off', label: 'Show', help: 'Page title, clock and buttons along the top.' },
  'layout.topBarItems': { type: 'string', default: DEFAULT_ITEMS, pattern: /^[a-zA-Z -]*$/, maxLength: 200, hidden: true, label: 'What the top bar shows' },

  'layout.openFullScreen': { type: 'boolean', default: false, label: 'Open full screen', help: 'They cover the taskbar too. F11 leaves.' },

  'motion.mode': { type: 'enum', values: ['full', 'reduced', 'off'], default: 'full', label: 'Animations', help: 'Reduced only fades.' },
  'motion.tabs': { type: 'boolean', default: true, label: 'Moving tabs', help: 'They glide to their place.' },
  'motion.screenshots': { type: 'boolean', default: true, label: 'Screenshots', help: 'They fly into the notch.' },
  'motion.downloads': { type: 'boolean', default: true, label: 'Downloads', help: 'They fly into the notch.' },
  'motion.looks': { type: 'boolean', default: true, label: 'Background and theme', help: 'A new one fades in.' },
  'motion.speed': { type: 'number', min: 0.5, max: 2, step: 0.1, default: 1, unit: 'x', label: 'Speed' },

  'sidebar.autoHide': { type: 'boolean', default: true, label: 'Hide to a notch', help: 'It folds away when you leave it.' },
  'sidebar.hideDelay': { type: 'number', min: 0, max: 3000, step: 50, default: 450, unit: 'ms', label: 'Hide delay' },
  'sidebar.revealOnEdge': { type: 'boolean', default: true, label: 'Open at the window edge', help: 'Move the pointer there to open it.' },
  'sidebar.side': { type: 'enum', values: ['left', 'right'], default: 'left', label: 'Side', help: 'The notch goes with it.' },
  'sidebar.width': { type: 'number', min: 200, max: 480, step: 4, default: 252, unit: 'px', label: 'Width' },
  'notch.jumpKeys': { type: 'boolean', default: true, label: 'Alt+1 to Alt+5 open notch tabs', help: 'In the order you pinned them.' },
  'notch.pins': { type: 'boolean', default: true, label: 'Pinned tabs', help: 'Always in sight.' },
  // The notch's widgets (issue #105), shown on hover after the tabs, in this order.
  'notch.alerts': { type: 'boolean', default: true, label: 'Messages', help: 'From sites, in Vitre\u2019s look.' },
  'notch.downloads': { type: 'boolean', default: true, label: 'Downloads', help: 'Your latest files.' },
  'notch.extensions': { type: 'boolean', default: true, label: 'Extensions', help: 'A list to open them from.' },
  'notch.timer': { type: 'boolean', default: true, label: 'Timer' },
  'notch.stopwatch': { type: 'boolean', default: false, label: 'Stopwatch' },
  'notch.clock': { type: 'boolean', default: true, label: 'Clock', help: 'The time, on the notch itself.' },
  'notch.clockFace': { type: 'enum', values: ['numbers', 'hands'], names: { numbers: 'Digital', hands: 'Analogue' }, default: 'numbers', label: 'Face' },
  'notch.clockZone': { type: 'enum', values: ['', 'UTC', 'America/Los_Angeles', 'America/New_York', 'Europe/London', 'Europe/Paris', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'],
    names: { '': 'None', UTC: 'UTC', 'America/Los_Angeles': 'Los Angeles', 'America/New_York': 'New York', 'Europe/London': 'London', 'Europe/Paris': 'Paris', 'Asia/Dubai': 'Dubai', 'Asia/Karachi': 'Karachi', 'Asia/Kolkata': 'Kolkata', 'Asia/Singapore': 'Singapore', 'Asia/Tokyo': 'Tokyo', 'Australia/Sydney': 'Sydney' },
    default: '', label: 'Second time zone', help: 'Under the time in the clock.' },
  'notch.note': { type: 'boolean', default: true, label: 'Notes', help: 'A pad to write and draw on.' },
  // src/core/pet.mjs has the pets.
  'notch.pet': { type: 'enum', values: ['none', ...Object.keys(PET_NAMES)], names: { none: 'None', ...PET_NAMES }, default: 'cat', label: 'Pet', help: 'Lives on the notch. Click to feed it, stroke to pet it.' },
  'sidebar.notch': { type: 'enum', values: ['all', 'activity', 'line'], default: 'all', names: { all: 'Everything', activity: 'Activity', line: 'Just a line' }, label: 'Shows', help: 'Activity is only sound, loading and files.' },
  'sidebar.keepNotch': { type: 'boolean', default: false, label: 'Stay beside the sidebar', help: 'Both in sight at once.' },
  'sidebar.notchSize': { type: 'enum', values: ['small', 'medium', 'large'], names: { small: 'Short', medium: 'Medium', large: 'Long' }, default: 'small', label: 'Length' },
  'notch.thickness': { type: 'number', min: 80, max: 150, step: 5, default: 100, unit: '%', label: 'Thickness' },
  // Both by dragging the notch in the picture above them (src/ui/notch-picture.mjs).
  'notch.place': { type: 'number', min: PLACE.min, max: PLACE.max, step: 1, default: PLACE.middle, unit: '%', label: 'Place along the edge' },
  'notch.gap': { type: 'number', min: GAP.min, max: GAP.max, step: 1, default: 10, unit: 'px', label: 'Distance from the edge' },
  'notch.roundness': { type: 'number', min: 20, max: 100, step: 5, default: 100, unit: '%', label: 'Roundness' },
  'sidebar.bookmarksFolder': { type: 'enum', values: ['toolbar', 'menu', 'other'], default: 'toolbar', label: 'Folder', help: 'What the bookmarks open on.' },

  'search.layout': { type: 'enum', values: ['grid', 'list'], default: 'grid', label: 'Layout', help: 'Grid shows large tiles, like an app launcher.' },

  'launcher.layout': { type: 'enum', values: ['circle', 'ring', 'list', 'cards'], default: 'circle', label: 'Look' },
  'launcher.trigger': { type: 'enum', values: ['toggle', 'hold'], default: 'toggle', label: 'Its key', help: 'Hold: let go to switch.' },
  'launcher.droplet': { type: 'boolean', default: true, label: 'Tab launcher', help: 'Tabs flow out like drops of water.' },

  'tabs.ctrlTabOrder': { type: 'enum', values: ['recent', 'firefox'], names: { recent: 'Recent', firefox: 'As listed' }, default: 'recent', label: 'Ctrl+Tab order', help: 'Recent goes by last use.' },
  'tabs.ctrlTabSpaces': { type: 'enum', values: ['one', 'all'], names: { one: 'This space', all: 'All spaces' }, default: 'one', label: 'Ctrl+Tab goes through' },
  'tabs.tileFollow': { type: 'boolean', default: true, label: 'Follow the pointer', help: 'Point at a page to use it, no click.' },
  'tabs.tileMoveKeys': { type: 'enum', values: ['Alt', 'Ctrl+Alt'], default: 'Alt', label: 'Move a page with', help: 'Hold with an arrow key.' },
  'hotkeys.switchTabs': { type: 'hotkey', default: 'Ctrl+Tab', label: 'Switch to recent tab' },

  'memory.unload': { type: 'boolean', default: true, label: 'Unload idle tabs', help: 'Frees memory. They reload when you return.' },
  'memory.unloadAfter': { type: 'number', min: 1, max: 240, step: 1, default: 20, unit: 'min', label: 'After' },
  'memory.maxLoaded': { type: 'number', min: 0, max: 100, step: 1, default: 0, label: 'Most loaded tabs', help: '0 goes by the memory of this computer.' },
  'memory.protectPinned': { type: 'boolean', default: true, label: 'Keep pinned tabs loaded' },

  // Each is for one hand where it can be, and none is one that the system keeps (system-shortcuts.mjs).
  'hotkeys.launcher': { type: 'hotkey', default: 'Alt+Q', label: 'Open tab launcher' },
  'hotkeys.search': { type: 'hotkey', default: 'Mod+Shift+F', label: 'Search tabs, bookmarks and history' },
  'hotkeys.bookmarks': { type: 'hotkey', default: 'Mod+Shift+B', label: 'Open bookmarks' },
  'hotkeys.history': { type: 'hotkey', default: 'Mod+H', defaults: { mac: 'Mod+Y' }, label: 'Open history' },
  'hotkeys.downloads': { type: 'hotkey', default: 'Mod+J', defaults: { linux: 'Mod+Shift+Y' }, label: 'Open downloads' },
  'hotkeys.pad': { type: 'hotkey', default: 'Alt+P', label: 'Open notes' },
  'hotkeys.sidebar': { type: 'hotkey', default: 'Mod+B', label: 'Show or hide sidebar' },
  'hotkeys.settings': { type: 'hotkey', default: 'Mod+,', label: 'Open Vitre settings' },
  'hotkeys.split': { type: 'hotkey', default: 'Alt+S', label: 'Split the window', help: 'Up to four pages.' },
  'hotkeys.leaveSplit': { type: 'hotkey', default: 'Alt+X', label: 'Take this page out' },
  'hotkeys.nextSpace': { type: 'hotkey', default: 'Alt+Shift+ArrowRight', label: 'Next space' },
  'hotkeys.previousSpace': { type: 'hotkey', default: 'Alt+Shift+ArrowLeft', label: 'Previous space' },
  'hotkeys.nextTile': { type: 'hotkey', default: 'Alt+W', label: 'Go to the next page' },
  'hotkeys.notchPin': { type: 'hotkey', default: 'Alt+N', label: 'Pin tab to the notch', help: 'Or right-click a tab.' },
  'hotkeys.unloadTab': { type: 'hotkey', default: 'Mod+Shift+U', label: 'Unload current tab' },

  'updates.check': { type: 'boolean', default: true, label: 'Tell me about new releases', help: 'Asks GitHub once a day.' },
};

export const MIGRATIONS = [];
