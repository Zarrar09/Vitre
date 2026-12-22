// Colours of their own for the parts of the window (issue #60): what can be set, what follows
// from it, and whether the text can still be read. A part with none follows the theme.

import { isPicture } from './backgrounds.mjs';
import { contrast, over, rgbOf } from './colour.mjs';

export const PARTS = { sidebar: 'Sidebar', notch: 'Notch', windows: 'Windows' };
export const ROLES = { glass: 'Glass', text: 'Text', highlight: 'Highlight' };

// They are appearance settings, so a theme file has them.
export const colourSetting = (part, role) => `appearance.colours.${part}.${role}`;

export const COLOUR_SETTINGS = Object.fromEntries(Object.keys(PARTS).flatMap(part => Object.keys(ROLES).map(role =>
  [colourSetting(part, role), { type: 'color', default: '', none: true, label: `${PARTS[part]} ${role}` }])));

const LIGHT_TEXT = '#ffffff', DARK_TEXT = '#1d1d1f';
const READABLE = 4.5;                                          // the contrast text needs, by WCAG
const COVER = 0.88;                                            // of glass with a colour of its own (part-colours.css)
const THEME_GLASS = { light: [236, 236, 241], dark: [34, 34, 38] };   // of a part without one, on Vitre's background
const THEME_BEHIND = { light: [234, 235, 241], dark: [19, 19, 23] };

// The text that reads best on a glass, and so whether that glass counts as dark.
const textOn = glass => (contrast(rgbOf(LIGHT_TEXT), rgbOf(glass)) >= contrast(rgbOf(DARK_TEXT), rgbOf(glass)) ? LIGHT_TEXT : DARK_TEXT);

// What a part is given: each '' where the theme decides, and the tone of its own glass.
// Its own glass always comes with text, as the theme's may not read on it.
export function partColours(settings, part) {
  const [glass, text, highlight] = Object.keys(ROLES).map(role => settings.get(colourSetting(part, role)));
  const readable = glass && textOn(glass);
  return { glass, text: text || readable, highlight, tone: glass ? toneFor(readable) : '' };
}

const toneFor = text => (text === LIGHT_TEXT ? 'dark' : 'light');

// Whether a part is light or dark with the theme's own glass: the theme's tone, but for the
// tint, which the sidebar and the notch follow, and the notch's smoked glass over a picture.
export function themeTone(settings, part, themeIsDark) {
  const tint = settings.get('appearance.tint'), behind = settings.get('appearance.background');
  if (part !== 'windows' && tint !== 'none') return tint;
  if (part === 'notch' && (isPicture(behind) || behind === 'colour')) return 'dark';
  return themeIsDark ? 'dark' : 'light';
}

// Whether text of the user's own is hard to read where it is hardest: over a picture that can be
// black in one place and white in another.
export function hardToRead(settings, part, themeIsDark) {
  const text = settings.get(colourSetting(part, 'text')), glass = settings.get(colourSetting(part, 'glass'));
  if (!text) return false;
  const surfaces = glass
    ? behindGlass(settings, themeIsDark).map(behind => over(rgbOf(glass), behind, COVER))
    : [THEME_GLASS[themeTone(settings, part, themeIsDark)]];
  return surfaces.some(surface => contrast(rgbOf(text), surface) < READABLE);
}

function behindGlass(settings, themeIsDark) {
  const kind = settings.get('appearance.background');
  if (isPicture(kind)) return [[0, 0, 0], [255, 255, 255]];
  if (kind === 'colour') return [rgbOf(settings.get('appearance.backgroundColor'))];
  return [THEME_BEHIND[themeIsDark ? 'dark' : 'light']];
}
