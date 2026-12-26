// Words found on a page are marked in the accent, where Firefox has a green of its own (issue #306).
// Without an accent it stays Firefox's: a mark is there to be seen. Written as defaults, which are
// not kept in the profile and which a person's own choice in about:config wins over.

import { contrastText } from '../../core/colour.mjs';

// The one that is gone to, and every other one with Highlight all.
const PREFS = {
  'ui.textSelectAttentionBackground': accent => accent,
  'ui.textSelectAttentionForeground': accent => contrastText(accent),
  'ui.textHighlightBackground': accent => mixed(accent, 0.3),
  'ui.textHighlightForeground': () => '#1d1d1f',
};
const HEX = /^#[0-9a-f]{6}$/i;

// The accent as a pale marker, on which dark text reads.
function mixed(hex, share) {
  const parts = hex.slice(1).match(/../g).map(part => Math.round(parseInt(part, 16) * share + 255 * (1 - share)));
  return `#${parts.map(part => part.toString(16).padStart(2, '0')).join('')}`;
}

export class FoundWords {
  #defaults; #was; #off;

  constructor({ win, settings }) {
    this.#defaults = win.Services.prefs.getDefaultBranch('');
    this.#was = null;
    this.#off = settings.on('appearance.accent', accent => this.#mark(accent));
    this.#mark(settings.get('appearance.accent'));
  }

  #mark(accent) {
    const colour = HEX.test(accent) ? accent : null;
    if (colour === this.#was) return;
    this.#was = colour;
    for (const [pref, of] of Object.entries(PREFS)) this.#defaults.setStringPref(pref, colour ? of(colour) : '');
  }

  dispose() { this.#off?.(); }
}
