// What the tour goes through, in this order (issue #354). A chapter:
//   { name, page, tasks, enter() }
// page, optional: the tour's own page it is shown on. enter(), optional: called before its first task;
// may give a function for when the chapter is left, which puts away what it opened. tasks: one thing
// to do after the other, each beside the thing itself:
//
//   title                 its name, or what it does
//   line, task            what it is for, and what to do now, a sentence each. Both can be functions,
//                         asked again and again
//   sign                  the name of the icon to look for
//   at()                  what it is about: an element, a box { x, y, w, h } or null for the window
//   area()                without that, the part of the window the bubble goes to the middle of
//   lit                   false for no light on it, 'ring' where the rest of the window stays bright
//   keys, rounds          the keys to press (key-caps.mjs)
//   gesture               the move that is shown (core/tour-gestures.mjs), or a function that names it
//   body(), wide          more in the bubble: { el, enter() }, enter gives a function to leave it by
//   side                  where the bubble goes if there is room: 'left', 'right', 'top', 'bottom'
//   beside()              the element the bubble goes to, if that is not the one the light is on
//   isDone()              whether it was done, by whoever
//   press()               what its keys do, if that is not the same as show(). It is done where they were
//                         pressed in a way that did nothing by itself, such as one after the other
//   show()                does it for them, once the move or the keys were shown (demo.mjs); gives 'more'
//                         when another move has to follow. Without it there is no button for that
//   cheer                 what is said once it was done, which stays for as long as it takes to read.
//                         Without it the next thing follows at once
//   points()              [icon, words] of what else there is to it
//   next                  what the button says that goes on, where that is the thing to do
//   enter()               called before it; may give a function for when it is left
//   holds()               whether it can be done: if not any more, it goes back to the task before
//   keepsFocus            what it is about has the keyboard, and keeps it
//   fits()                whether there is anything to do, as the settings are now
//
// A new chapter is a function in one of the files below that gives it, and its name in the list.

import { hello, look } from './opening.mjs';
import { edges, notch, sound } from './around.mjs';
import { notes, settings, split } from './at-work.mjs';
import { inside } from './inside.mjs';
import { yours } from './yours.mjs';
import { ready } from './ready.mjs';

// parts: { root, win, settings, platform, files, motion, model, tabs, pages, close() }, the parts of
// the window that are tried, by their names in vitre.mjs: { island, tools, pet, dock, launcher,
// addressBar, picker, pad, settingsPage }, downloads, a StagedDownloads, extensions, the host's, and
// what start-rows.mjs takes. Any of the last three can be missing. tones: a TourTones, rays: a TourRays.
export const tourChapters = parts => [hello, look, notch, inside, edges, sound, split, notes, settings, yours, ready].map(chapter => chapter(parts)).filter(Boolean);
