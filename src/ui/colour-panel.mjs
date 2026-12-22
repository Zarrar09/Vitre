// Colours for each part of the window (issue #60): the window in small, where a press picks the
// part, and under it the colours of its glass, its text and what is chosen in it. Auto leaves
// one to the theme.

import { h } from './dom.mjs';
import { Popover } from './popover.mjs';
import { PARTS, ROLES, colourSetting, hardToRead, partColours, themeTone } from '../core/part-colours.mjs';

// A few that go together. Any other is one press further, in the system's own colour window.
const SWATCHES = {
  glass: { '#1f2a44': 'Night', '#24382f': 'Forest', '#43273a': 'Plum', '#f3eee3': 'Sand', '#e4ecf7': 'Mist' },
  text: { '#ffffff': 'White', '#f4e7cf': 'Cream', '#cfe3ff': 'Ice', '#1d1d1f': 'Black', '#2b2a55': 'Ink' },
  highlight: { '#5e5ce6': 'Indigo', '#ffb547': 'Amber', '#30b27a': 'Green', '#ff6b8a': 'Rose', '#3a9bdc': 'Blue' },
};
// How the theme's own glass is drawn in the picture.
const THEME_LOOK = {
  light: { glass: 'rgb(255 255 255 / 0.56)', text: 'rgb(29 29 31)' },
  dark: { glass: 'rgb(38 38 42 / 0.6)', text: 'rgb(255 255 255)' },
};
const NOTCH_AT_REST = { glass: 'rgb(0 0 0)', text: 'rgb(255 255 255)' };

export class ColourPanel {
  #settings; #popover; #unsubscribe; #dark;
  #part = 'sidebar';
  #rows = new Map();   // role -> its controls

  constructor({ settings, motion, root }) {
    this.#settings = settings;
    this.#dark = root.ownerDocument.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
    this.pictures = Object.keys(PARTS).map(part => pictureOf(part, () => this.#choose(part)));
    this.tabs = Object.entries(PARTS).map(([part, name]) => h('input', { type: 'radio', name: 'vt-cp-part', value: part, 'aria-label': name, onchange: () => this.#choose(part) }));
    this.noteEl = h('p', { class: 'vt-cp-note', role: 'status' });
    this.fixBtn = h('button', { class: 'vt-st-btn', type: 'button', text: 'Fix', title: 'Use text that reads on this glass', onclick: () => this.#set('text', '') });
    this.autoBtn = h('button', { class: 'vt-st-btn', type: 'button', text: 'All auto', title: 'Leave every colour of this part to the theme', onclick: () => { for (const role of Object.keys(ROLES)) this.#set(role, ''); } });
    this.el = h('div', { class: 'vt-cp', 'aria-label': 'Colours of each part' },
      h('div', { class: 'vt-cp-picture' }, h('span', { class: 'vt-cp-page' }), this.pictures),
      h('div', { class: 'vt-st-segmented vt-cp-tabs', role: 'radiogroup', 'aria-label': 'Part of the window' },
        this.tabs.map(input => h('label', { class: 'vt-st-seg' }, input, h('span', { text: PARTS[input.value] })))),
      h('div', { class: 'vt-st-group' }, Object.keys(ROLES).map(role => this.#row(role))),
      h('div', { class: 'vt-cp-foot' }, this.noteEl, this.fixBtn, this.autoBtn));
    root.append(this.el);
    this.#popover = new Popover({ el: this.el, motion });
    this.#unsubscribe = settings.on('*', ({ key }) => { if (this.isOpen && key.startsWith('appearance.')) this.#show(); });
  }

  get isOpen() { return this.#popover.isOpen; }

  // anchor: the button it was asked for from.
  toggle(anchor) {
    if (this.isOpen) { this.#popover.close(); return; }
    this.#show();
    this.#popover.open(anchor);
    this.tabs.find(input => input.checked).focus();
  }

  #choose(part) {
    this.#part = part;
    this.#show();
  }

  #set(role, colour) { this.#settings.set(colourSetting(this.#part, role), colour); }

  #row(role) {
    const pick = (colour, name, props) => h('button', { type: 'button', title: name, 'aria-label': `${ROLES[role]}: ${name}`, 'data-colour': colour, onclick: () => this.#set(role, colour), ...props });
    const buttons = [
      pick('', 'Auto', { class: 'vt-cp-auto', text: 'Auto' }),
      ...Object.entries(SWATCHES[role]).map(([colour, name]) => pick(colour, name, { class: 'vt-st-swatch', style: { background: colour } })),
    ];
    const input = h('input', { type: 'color', class: 'vt-st-color', title: 'Another colour', 'aria-label': `${ROLES[role]}: another colour`, oninput: e => this.#set(role, e.target.value) });
    this.#rows.set(role, { buttons, input });
    return h('div', { class: 'vt-st-row vt-cp-row', role: 'group', 'aria-label': ROLES[role] }, h('span', { class: 'vt-st-label', text: ROLES[role] }), buttons, input);
  }

  #show() {
    const settings = this.#settings, theme = settings.get('appearance.theme');
    const themeIsDark = theme === 'system' ? !!this.#dark?.matches : theme === 'dark';
    for (const input of this.tabs) input.checked = input.value === this.#part;
    for (const picture of this.pictures) {
      const { part } = picture.dataset, own = partColours(settings, part);
      const look = part === 'notch' ? NOTCH_AT_REST : THEME_LOOK[themeTone(settings, part, themeIsDark)];
      const text = own.text || look.text;
      picture.setAttribute('aria-pressed', String(part === this.#part));
      picture.style.setProperty('--vt-cp-glass', own.glass || look.glass);
      picture.style.setProperty('--vt-cp-text', text);
      picture.style.setProperty('--vt-cp-highlight', own.highlight || settings.get('appearance.accent') || text);
    }
    let own = false;
    for (const [role, { buttons, input }] of this.#rows) {
      const colour = settings.get(colourSetting(this.#part, role));
      const known = buttons.find(button => button.dataset.colour === colour);
      for (const button of buttons) { button.setAttribute('aria-pressed', String(button === known)); button.classList.toggle('vt-on', button === known); }
      input.classList.toggle('vt-on', !known);
      input.style.setProperty('--vt-cp-own', known ? 'transparent' : colour);
      if (colour) { input.value = colour; own = true; }
    }
    const hard = hardToRead(settings, this.#part, themeIsDark);
    this.noteEl.textContent = hard ? 'This text is hard to read' : 'Auto follows your theme';
    this.noteEl.toggleAttribute('data-hard', hard);
    this.fixBtn.hidden = !hard;
    this.autoBtn.disabled = !own;
  }

  dispose() {
    this.#unsubscribe();
    this.#popover.dispose();
  }
}

// One part as it is in the picture: a few lines of text, one of them chosen. The notch at rest
// is only a pill.
function pictureOf(part, onclick) {
  const lines = part === 'notch' ? 1 : 4;
  return h('button', { class: 'vt-cp-part', type: 'button', 'data-part': part, title: PARTS[part], 'aria-label': PARTS[part], tabindex: '-1', onclick },
    Array.from({ length: lines }, () => h('span', { class: 'vt-cp-line' })));
}
