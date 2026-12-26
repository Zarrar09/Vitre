// Words found on a page are marked in the accent, where Firefox has a green and a pink of its own
// (issue #306). Written as defaults, which are not kept in the profile and which a person's own choice
// in about:config wins over.

import { contrastText, over, rgbOf } from '../../core/colour.mjs';

const GREY = [194, 194, 200];
const TINT = 0.28;           // how much of the accent is in the grey of the others
const INK = '#1d1d1f';       // what is written on them, and the accent where there is none

// What marks the word that is gone to, and every other one with Highlight all. The others are a
// tinted grey, not a pale accent: Firefox swaps the two colours of a mark that hardly differs from
// the page, and a pale yellow on white came out as black blocks.
const marks = accent => ({
  'ui.textSelectAttentionBackground': accent,
  'ui.textSelectAttentionForeground': contrastText(accent),
  'ui.textHighlightBackground': `rgb(${over(rgbOf(accent), GREY, TINT).map(Math.round).join(', ')})`,
  'ui.textHighlightForeground': INK,
});

export class FoundWords {
  #defaults; #off;

  constructor({ win, settings }) {
    this.#defaults = win.Services.prefs.getDefaultBranch('');
    this.#off = settings.on('appearance.accent', accent => this.#mark(accent));
    this.#mark(settings.get('appearance.accent'));
  }

  // accent: '' for none. A pref is never left empty, as that would be black on black.
  #mark(accent) {
    for (const [pref, colour] of Object.entries(marks(accent || INK))) this.#defaults.setStringPref(pref, colour);
  }

  dispose() { this.#off?.(); }
}
