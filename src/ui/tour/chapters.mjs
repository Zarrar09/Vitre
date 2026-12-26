// What the tour goes through, in this order (issue #354). A chapter:
//   { name, page, tasks, enter() }
// page, optional: the tour's own page it is shown on. enter(), optional: called before its first task;
// may give a function for when the chapter is left, which puts away what it opened. tasks: one thing
// to do after the other, each beside the thing itself:
//
//   title, line           a few words. line can be a function, asked again and again
//   at()                  what it is about: an element, a box { x, y, w, h } or null for the window
//   lit                   false for no light on it, 'ring' where the rest of the window stays bright
//   keys, rounds          the keys to press (key-caps.mjs)
//   gesture               the move that is shown (core/tour-gestures.mjs), or a function that names it
//   body(), wide          more in the bubble: { el, enter() }, enter gives a function to leave it by
//   side                  where the bubble goes if there is room: 'left', 'right', 'top', 'bottom'
//   beside()              the element the bubble goes to, if that is not the one the light is on
//   isDone()              whether it was done, by whoever
//   show()                does it for them. Without it there is no button for that
//   cheer, rest           what is said then, and how long until it goes on
//   next                  what the button says that goes on, where that is the thing to do
//   enter()               called before it; may give a function for when it is left
//   holds()               whether it can still be done: if not, it goes back to the task before
//   keepsFocus            what it is about has the keyboard, and keeps it
//   fits()                whether there is anything to do, as the settings are now
//
// A new chapter is a function in one of the files below that gives it, and its name in the list.

import { hello, look } from './opening.mjs';
import { edges, notch, sound } from './around.mjs';
import { notes, settings, split } from './at-work.mjs';
import { ready } from './ready.mjs';

// parts: { root, win, settings, platform, files, motion, model, tabs, pages, close() }, the parts of
// the window that are tried, by their names in vitre.mjs: { island, tools, pet, dock, launcher,
// addressBar, picker, pad, settingsPage }, and what start-rows.mjs takes.
export const tourChapters = parts => [hello, look, notch, edges, sound, split, notes, settings, ready].map(chapter => chapter(parts)).filter(Boolean);
