// What Vitre can paint behind its glass, by the values of the Background setting.

// Soft glows with a light and a dark version each, in glass.css as --vt-bg-<name>.
export const GLOWS = { vitre: 'Vitre', aurora: 'Aurora', dusk: 'Dusk', tide: 'Tide' };
// Pictures that come with Vitre (issue #288), in src/ui/backgrounds as <name>.webp.
export const SCENES = { mist: 'Mist' };
// The last two are the user's own.
export const BACKGROUNDS = [...Object.keys(GLOWS), ...Object.keys(SCENES), 'colour', 'photo'];

export const isScene = kind => Object.hasOwn(SCENES, kind);
// Whether it is a picture, which can be light in one place and dark in another.
export const isPicture = kind => kind === 'photo' || isScene(kind);
