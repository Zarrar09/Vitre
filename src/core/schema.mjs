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
  { id: 'layout', label: 'Layout', icon: 'sidebar', about: 'Sidebar, address bar', groups: [
    { title: 'Sidebar', keys: ['sidebar.autoHide', 'sidebar.revealOnEdge', 'sidebar.side', 'sidebar.width', 'profile.picture'] },
    { title: 'Address bar', keys: ['layout.addressBar', 'layout.addressBarPosition'] },
    { title: 'Bookmarks', keys: ['sidebar.bookmarksFolder', 'hotkeys.bookmarks'] },
  ] },
  { id: 'notch', label: 'Notch', icon: 'apps', about: 'Shape, widgets, pet', groups: [
    { keys: ['sidebar.notch'] },
    { title: 'Shape', notchPicture: true, keys: ['notch.thickness', 'sidebar.notchSize', 'notch.roundness'] },
    { title: 'Notch tabs', keys: ['hotkeys.notchPin', 'notch.jumpKeys'] },
    { title: 'On the notch', chips: true, keys: ['notch.pins', 'notch.alerts', 'notch.downloads', 'notch.extensions', 'notch.timer', 'notch.stopwatch', 'notch.clock', 'notch.note'] },
    { title: 'Pet', pets: true },
    { keys: ['notch.clockZone'] },
  ] },
  { id: 'tabs', label: 'Tabs', icon: 'tabs', about: 'Launcher, spaces, memory', groups: [
    { title: 'Switching', keys: ['tabs.ctrlTabOrder', 'launcher.layout', 'launcher.trigger'] },
    { title: 'Spaces', keys: ['tabs.ctrlTabSpaces', 'hotkeys.nextSpace', 'hotkeys.previousSpace'] },
    { title: 'Memory', keys: ['memory.unload', 'memory.unloadAfter', 'memory.protectPinned'] },
  ] },
  { id: 'split', label: 'Window', icon: 'split', about: 'Top bar, split window', groups: [
    { keys: ['layout.openFullScreen'] },
    { title: 'Top bar', topBar: true, keys: ['layout.topBar'] },
    { title: 'Split window', keys: ['tabs.tileFollow', 'tabs.tileMoveKeys'] },
    { title: 'Split window shortcuts', keys: ['hotkeys.split', 'hotkeys.nextTile', 'hotkeys.leaveSplit'] },
  ] },
  { id: 'motion', label: 'Animations', icon: 'motion', about: 'How much moves, and what', groups: [
    { keys: ['motion.mode', 'motion.speed'] },
    { title: 'What moves', keys: ['motion.tabs', 'motion.screenshots', 'motion.downloads', 'motion.looks', 'launcher.droplet'] },
  ] },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'keyboard', about: 'Every key, and your own', groups: [
    { keys: ['hotkeys.switchTabs', 'hotkeys.launcher', 'hotkeys.search', 'hotkeys.history', 'hotkeys.downloads', 'hotkeys.pad', 'hotkeys.sidebar', 'hotkeys.settings', 'hotkeys.unloadTab'] },
    { browserKeys: true },
  ] },
  { id: 'about', label: 'About', icon: 'info', about: 'Updates, import, reset', groups: [
    { keys: ['updates.check'] },
    { title: 'First steps', start: true },
    { title: 'Files and reset', files: true },
    { title: 'Built with', credits: true },
  ] },
];

export const SCHEMA = {
  'appearance.theme': { type: 'enum', values: ['system', 'light', 'dark'], default: 'system', label: 'Theme' },
  'appearance.accent': { type: 'color', default: '#5e5ce6', none: true, panel: 'colours', label: 'Accent colour', help: 'For what is chosen. The brush colours each part of the window.' },
  // Those of each part, chosen in a panel that the accent's row opens (colour-panel.mjs).
  ...COLOUR_SETTINGS,
  'appearance.siteIcons': { type: 'enum', values: ['clear', 'colour'], default: 'clear', panel: 'icons', label: 'Site icons', help: 'Clear draws every site in one tone. Colour keeps their own. The button has packs for Vitre\u2019s icons, and your own.' },
  // Chosen in the panel that the row above opens (icon-panel.mjs).
  'appearance.iconPack': { type: 'enum', values: Object.keys(PACKS), names: PACKS, default: 'outline', label: 'Icon pack' },
  'appearance.sidebarGlass': { type: 'enum', values: ['clear', 'frosted'], default: 'clear', label: 'Glass', help: 'Clear shows the background sharp. Frosted blurs it.' },
  // What Vitre paints behind its glass (issue #100). The window is never see-through.
  'appearance.background': { type: 'enum', values: BACKGROUNDS, default: 'vitre', label: 'Background' },
  'appearance.backgroundColor': { type: 'color', default: '#44506b', label: 'Background colour' },
  // The photo's file name in the profile, never a path or an address, so nothing is loaded
  // from elsewhere (FirefoxFiles.pickImage copies the photo in).
  'appearance.backgroundImage': { type: 'string', default: '', pattern: /^background-\d+\.(jpg|png|webp|avif)$/, maxLength: 64, label: 'Background photo' },
  'appearance.tint': { type: 'enum', values: ['none', 'light', 'dark'], default: 'none', label: 'Tint', help: 'A veil over busy backgrounds.' },
  'appearance.lens': { type: 'boolean', default: true, label: 'Liquid edges', help: 'Bends the background at the edges of the glass, like thick crystal, with a light that follows the pointer.' },
  'appearance.blur': { type: 'number', min: 0, max: 80, step: 1, default: 28, unit: 'px', label: 'Glass blur' },
  'appearance.opacity': { type: 'number', min: 0.05, max: 1, step: 0.01, default: 0.52, label: 'Glass opacity' },
  'appearance.radius': { type: 'number', min: 0, max: 24, step: 1, default: 16, unit: 'px', label: 'Corners', stops: [[4, 'Sharp'], [10, 'Soft'], [16, 'Round']] },
  'appearance.transparency': { type: 'enum', values: ['system', 'full', 'reduced'], default: 'full', label: 'Transparency', help: 'Reduced makes every surface solid. System follows Windows.' },

  // Drawn by the system from src/ui/cursor-looks.mjs, where the host can (issue #168).
  'appearance.cursor': { type: 'enum', values: Object.keys(CURSOR_NAMES), names: CURSOR_NAMES, default: 'system', label: 'Cursor' },
  'appearance.cursorSize': { type: 'enum', values: Object.keys(CURSOR_SIZES), default: 'normal', label: 'Cursor size' },

  // Yours, not part of the look, so a shared theme leaves it out.
  'profile.picture': { type: 'string', control: 'picture', default: '', pattern: PICTURE, maxLength: 40, label: 'Your picture', help: 'On the round button at the foot of the sidebar: an emoji, your initials or a photo.' },

  'layout.addressBar': { type: 'enum', values: ['auto hide', 'keyboard only', 'always'], default: 'auto hide', label: 'Show', help: 'Auto hide brings it in with Ctrl+L or the top edge of the window.' },
  'layout.addressBarPosition': { type: 'enum', values: ['top', 'centre', 'bottom'], default: 'top', label: 'Position' },

  'layout.topBar': { type: 'enum', values: ['off', 'auto hide', 'always'], default: 'off', label: 'Show', help: 'A slim bar with the page title, a clock and buttons. Auto hide brings it in from the top edge.' },
  'layout.topBarItems': { type: 'string', default: DEFAULT_ITEMS, pattern: /^[a-zA-Z -]*$/, maxLength: 200, hidden: true, label: 'What the top bar shows' },

  'layout.openFullScreen': { type: 'boolean', default: false, label: 'Open full screen', help: 'New windows fill the whole screen, taskbar and all. F11 leaves it, and so do the window buttons at the top right corner.' },

  'motion.mode': { type: 'enum', values: ['full', 'reduced', 'off'], default: 'full', label: 'Animations', help: 'Reduced only fades. Your system\u2019s own setting for less motion always counts.' },
  'motion.tabs': { type: 'boolean', default: true, label: 'Moving tabs', help: 'Tabs make room and glide to their place, in the sidebar and in a split window.' },
  'motion.screenshots': { type: 'boolean', default: true, label: 'Screenshots', help: 'A picture you take of a page flies into the notch.' },
  'motion.downloads': { type: 'boolean', default: true, label: 'Downloads', help: 'A file flies into the notch when its download starts.' },
  'motion.looks': { type: 'boolean', default: true, label: 'Background and theme', help: 'A new one fades in over the old one.' },
  'motion.speed': { type: 'number', min: 0.5, max: 2, step: 0.1, default: 1, unit: 'x', label: 'Speed' },

  'sidebar.autoHide': { type: 'boolean', default: true, label: 'Hide to a notch', help: 'Folds away when the pointer leaves it.' },
  'sidebar.hideDelay': { type: 'number', min: 0, max: 3000, step: 50, default: 450, unit: 'ms', label: 'Hide delay' },
  'sidebar.revealOnEdge': { type: 'boolean', default: true, label: 'Reveal at the screen edge' },
  'sidebar.side': { type: 'enum', values: ['left', 'right'], default: 'left', label: 'Side' },
  'sidebar.width': { type: 'number', min: 200, max: 480, step: 4, default: 252, unit: 'px', label: 'Width' },
  'notch.jumpKeys': { type: 'boolean', default: true, label: 'Alt+1 to Alt+5 open notch tabs', help: 'In the order they were pinned. Notch tabs also come right after the last tab in Ctrl+Tab.' },
  'notch.pins': { type: 'boolean', default: true, label: 'Pinned tabs', help: 'In sight all the time, and not only while the notch is open.' },
  // The notch's widgets (issue #105), shown on hover after the tabs, in this order.
  'notch.alerts': { type: 'boolean', default: true, label: 'Messages', help: 'What sites tell you, in Vitre\'s look. Off, your system shows it.' },
  'notch.downloads': { type: 'boolean', default: true, label: 'Downloads', help: 'Your latest files, to open or find in their folder.' },
  'notch.extensions': { type: 'boolean', default: true, label: 'Extensions', help: 'A list to open your extensions from.' },
  'notch.timer': { type: 'boolean', default: true, label: 'Timer' },
  'notch.stopwatch': { type: 'boolean', default: false, label: 'Stopwatch' },
  'notch.clock': { type: 'boolean', default: true, label: 'Clock', help: 'The time on the notch itself, hours over minutes.' },
  'notch.clockZone': { type: 'enum', values: ['', 'UTC', 'America/Los_Angeles', 'America/New_York', 'Europe/London', 'Europe/Paris', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'],
    names: { '': 'None', UTC: 'UTC', 'America/Los_Angeles': 'Los Angeles', 'America/New_York': 'New York', 'Europe/London': 'London', 'Europe/Paris': 'Paris', 'Asia/Dubai': 'Dubai', 'Asia/Karachi': 'Karachi', 'Asia/Kolkata': 'Kolkata', 'Asia/Singapore': 'Singapore', 'Asia/Tokyo': 'Tokyo', 'Australia/Sydney': 'Sydney' },
    default: '', label: 'Second time zone', help: 'Shown under the time in the clock.' },
  'notch.note': { type: 'boolean', default: true, label: 'Notes', help: 'A pad to write and draw on, in a window of its own.' },
  // src/core/pet.mjs has the pets.
  'notch.pet': { type: 'enum', values: ['none', ...Object.keys(PET_NAMES)], names: { none: 'None', ...PET_NAMES }, default: 'cat', label: 'Pet', help: 'Lives on top of the notch. Click it to feed it.' },
  'sidebar.notch': { type: 'enum', values: ['all', 'activity', 'line'], default: 'all', label: 'Notch', help: 'All shows your pinned tabs, sound, loading and downloads, and opens on hover. Line keeps it a line.' },
  'sidebar.notchSize': { type: 'enum', values: ['small', 'medium', 'large'], names: { small: 'Short', medium: 'Medium', large: 'Long' }, default: 'small', label: 'Length' },
  'notch.thickness': { type: 'number', min: 80, max: 150, step: 5, default: 100, unit: '%', label: 'Thickness' },
  // Both by dragging the notch in the picture above them (src/ui/notch-picture.mjs).
  'notch.place': { type: 'number', min: PLACE.min, max: PLACE.max, step: 1, default: PLACE.middle, unit: '%', label: 'Place along the edge' },
  'notch.gap': { type: 'number', min: GAP.min, max: GAP.max, step: 1, default: 10, unit: 'px', label: 'Distance from the edge' },
  'notch.roundness': { type: 'number', min: 20, max: 100, step: 5, default: 100, unit: '%', label: 'Roundness' },
  'sidebar.bookmarksFolder': { type: 'enum', values: ['toolbar', 'menu', 'other'], default: 'toolbar', label: 'Folder', help: 'Where the bookmarks panel starts.' },

  'search.layout': { type: 'enum', values: ['grid', 'list'], default: 'grid', label: 'Layout', help: 'Grid shows large tiles, like an app launcher.' },

  'launcher.layout': { type: 'enum', values: ['circle', 'ring', 'list', 'cards'], default: 'circle', label: 'Tab launcher' },
  'launcher.trigger': { type: 'enum', values: ['toggle', 'hold'], default: 'toggle', label: 'Launcher shortcut', help: 'Hold switches tab when you let go.' },
  'launcher.droplet': { type: 'boolean', default: true, label: 'Tab launcher', help: 'Tabs flow out of the pointer like drops of water, and back into it.' },

  'tabs.ctrlTabOrder': { type: 'enum', values: ['recent', 'firefox'], default: 'recent', label: 'Ctrl+Tab order', help: 'Recent steps through tabs by last use.' },
  'tabs.ctrlTabSpaces': { type: 'enum', values: ['one', 'all'], names: { one: 'This space', all: 'All spaces' }, default: 'one', label: 'Ctrl+Tab goes through' },
  'tabs.tileFollow': { type: 'boolean', default: true, label: 'Active tile follows the pointer', help: 'The page under the pointer is the one in use, without a click.' },
  'tabs.tileMoveKeys': { type: 'enum', values: ['Alt', 'Ctrl+Alt'], default: 'Alt', label: 'Keys that move a tile', help: 'Held with an arrow key. In a split window, Alt and an arrow then move the tile instead of going back or forward.' },
  'hotkeys.switchTabs': { type: 'hotkey', default: 'Ctrl+Tab', label: 'Switch to recent tab' },

  'memory.unload': { type: 'boolean', default: true, label: 'Unload idle tabs', help: 'A tab reloads when you go back to it.' },
  'memory.unloadAfter': { type: 'number', min: 1, max: 240, step: 1, default: 20, unit: 'min', label: 'After' },
  'memory.maxLoaded': { type: 'number', min: 0, max: 100, step: 1, default: 0, label: 'Most loaded tabs', help: '0 goes by the memory of this computer.' },
  'memory.protectPinned': { type: 'boolean', default: true, label: 'Keep pinned tabs loaded' },

  // GNOME and KDE both keep Alt+Space for themselves (window menu, KRunner), so Linux gets another default.
  'hotkeys.launcher': { type: 'hotkey', default: 'Alt+Space', defaults: { linux: 'Ctrl+Alt+Space' }, label: 'Open tab launcher' },
  'hotkeys.search': { type: 'hotkey', default: 'Mod+Shift+F', label: 'Search tabs, bookmarks and history' },
  'hotkeys.bookmarks': { type: 'hotkey', default: 'Mod+Shift+B', label: 'Open bookmarks' },
  'hotkeys.history': { type: 'hotkey', default: 'Mod+H', defaults: { mac: 'Mod+Y' }, label: 'Open history' },
  'hotkeys.downloads': { type: 'hotkey', default: 'Mod+J', defaults: { linux: 'Mod+Shift+Y' }, label: 'Open downloads' },
  'hotkeys.pad': { type: 'hotkey', default: 'Alt+P', label: 'Open notes' },
  'hotkeys.sidebar': { type: 'hotkey', default: 'Mod+B', label: 'Show or hide sidebar' },
  'hotkeys.settings': { type: 'hotkey', default: 'Mod+,', label: 'Open Vitre settings' },
  'hotkeys.split': { type: 'hotkey', default: 'Alt+S', label: 'Split the window', help: 'Asks which tab goes beside this page. Up to four fit.' },
  'hotkeys.leaveSplit': { type: 'hotkey', default: 'Alt+Shift+S', label: 'Take this page out of the split' },
  'hotkeys.nextSpace': { type: 'hotkey', default: 'Alt+Shift+ArrowRight', label: 'Next space' },
  'hotkeys.previousSpace': { type: 'hotkey', default: 'Alt+Shift+ArrowLeft', label: 'Previous space' },
  'hotkeys.nextTile': { type: 'hotkey', default: 'Alt+W', label: 'Go to the next tile' },
  'hotkeys.notchPin': { type: 'hotkey', default: 'Alt+N', label: 'Pin tab to the notch', help: 'Pins the current tab to the top of the notch, or takes it off. Right-click a tab for the same.' },
  'hotkeys.unloadTab': { type: 'hotkey', default: 'Mod+Shift+U', label: 'Unload current tab' },

  'updates.check': { type: 'boolean', default: true, label: 'Tell me about new releases', help: 'Asks GitHub once a day. Off means no request at all.' },
};

export const MIGRATIONS = [];
