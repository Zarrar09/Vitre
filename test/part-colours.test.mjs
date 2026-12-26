import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, contrastText, over, rgbOf } from '../src/core/colour.mjs';
import { COLOUR_SETTINGS, colourSetting, hardToRead, partColours, themeTone } from '../src/core/part-colours.mjs';
import { exportTheme, importTheme } from '../src/core/themes.mjs';
import { clearPartColours, showPartColours } from '../src/ui/part-colours.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { Settings } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';

const settingsWith = values => {
  const settings = new Settings(new MemoryPrefs(), SCHEMA);
  for (const [key, value] of Object.entries(values)) settings.set(key, value);
  return settings;
};

test('contrast is 21 for black on white and 1 for a colour on itself', () => {
  assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(contrast([90, 90, 90], [90, 90, 90]), 1);
  assert.deepEqual(rgbOf('#1f2a44'), [31, 42, 68]);
  assert.equal(rgbOf('nope'), null);
  assert.deepEqual(over([200, 0, 0], [0, 100, 0], 0.5), [100, 50, 0]);
});

test('contrastText', () => {
  assert.equal(contrastText('#0a84ff'), '#fff');
  assert.equal(contrastText('#ffffff'), '#000');
  assert.equal(contrastText('nope'), '#fff');
});

test('a glass of its own brings text that reads on it, unless there is text too', () => {
  const settings = settingsWith({ [colourSetting('sidebar', 'glass')]: '#1f2a44' });
  assert.deepEqual(partColours(settings, 'sidebar'), { glass: '#1f2a44', text: '#ffffff', highlight: '', tone: 'dark' });
  settings.set(colourSetting('sidebar', 'glass'), '#f3eee3');
  assert.deepEqual(partColours(settings, 'sidebar'), { glass: '#f3eee3', text: '#1d1d1f', highlight: '', tone: 'light' });
  settings.set(colourSetting('sidebar', 'text'), '#2b2a55');
  assert.equal(partColours(settings, 'sidebar').text, '#2b2a55');
  assert.equal(partColours(settings, 'sidebar').tone, 'light', 'the tone is that of the glass');
  assert.deepEqual(partColours(settings, 'notch'), { glass: '', text: '', highlight: '', tone: '' }, 'the others follow the theme');
});

test('text of your own is measured on the glass it is on', () => {
  const settings = settingsWith({ [colourSetting('sidebar', 'glass')]: '#f3eee3' });
  assert.equal(hardToRead(settings, 'sidebar', false), false, 'never when Vitre picks it');
  settings.set(colourSetting('sidebar', 'text'), '#f4e7cf');
  assert.equal(hardToRead(settings, 'sidebar', false), true, 'cream on sand');
  settings.set(colourSetting('sidebar', 'text'), '#1d1d1f');
  assert.equal(hardToRead(settings, 'sidebar', false), false);
});

test('without a glass of its own the text is measured on the theme\'s', () => {
  const settings = settingsWith({ [colourSetting('windows', 'text')]: '#ffffff' });
  assert.equal(hardToRead(settings, 'windows', false), true);
  assert.equal(hardToRead(settings, 'windows', true), false);
  settings.set('appearance.tint', 'dark');
  settings.set(colourSetting('sidebar', 'text'), '#ffffff');
  assert.equal(hardToRead(settings, 'sidebar', false), false, 'a dark tint makes the sidebar dark in a light theme');
  assert.equal(hardToRead(settings, 'windows', false), true, 'and not the windows');
});

test('over a photo, glass counts with both black and white behind it', () => {
  const settings = settingsWith({ [colourSetting('notch', 'glass')]: '#6a6a6a', [colourSetting('notch', 'text')]: '#ffffff' });
  assert.equal(hardToRead(settings, 'notch', true), false);
  settings.set('appearance.background', 'photo');
  assert.equal(hardToRead(settings, 'notch', true), true);
  assert.equal(themeTone(settings, 'notch', false), 'dark', 'its own glass over a photo is smoked');
  settings.set('appearance.background', 'mist');
  assert.equal(hardToRead(settings, 'notch', true), true, 'a picture that comes with Vitre counts the same');
  assert.equal(themeTone(settings, 'notch', false), 'dark');
});

test('they go with a theme file', () => {
  const key = colourSetting('notch', 'highlight');
  const theme = exportTheme(settingsWith({ [key]: '#ffb547' }));
  for (const name of Object.keys(COLOUR_SETTINGS)) assert.ok(name in theme.values, name);
  const settings = settingsWith({ [colourSetting('sidebar', 'glass')]: '#1f2a44' });
  importTheme(settings, theme);
  assert.equal(settings.get(key), '#ffb547');
  assert.equal(settings.get(colourSetting('sidebar', 'glass')), '', 'Auto in the file is Auto after it');
});

test('the stylesheet gets a variable for each colour and the names of those that are set', () => {
  const props = new Map(), attrs = new Map();
  const el = { style: { setProperty: (name, value) => props.set(name, value), removeProperty: name => props.delete(name) }, setAttribute: (name, value) => attrs.set(name, value), removeAttribute: name => attrs.delete(name) };
  showPartColours(el, { sidebar: { glass: '#1f2a44', text: '#ffffff', highlight: '', tone: 'dark' }, windows: { glass: '', text: '', highlight: '#ffb547', tone: '' } });
  assert.equal(attrs.get('data-vt-own'), 'sidebar-glass sidebar-dark sidebar-text windows-highlight');
  assert.equal(props.get('--vt-sidebar-glass'), '31 42 68');
  assert.equal(props.get('--vt-windows-on-highlight'), '#000');
  showPartColours(el, { windows: { glass: '', text: '#ffffff', highlight: '', tone: '' } });
  assert.equal(attrs.get('data-vt-own'), 'windows-text', 'what was set before is gone');
  assert.deepEqual([...props.keys()], ['--vt-windows-text']);
  clearPartColours(el);
  assert.equal(props.size + attrs.size, 0);
});
