// A small glass notice in the bottom right corner that says a newer Vitre release is out.
// It never takes focus and never blocks the page.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

export class UpdateNotice {
  #version = null;

  // openRelease(url) opens the release page; onDismiss(version) is called on "Later".
  constructor({ root, openRelease, onDismiss }) {
    this.text = h('span', { class: 'vt-notice-text' });
    this.link = h('button', { class: 'vt-notice-action', type: 'button', text: 'See release' });
    this.close = h('button', { class: 'vt-icon-button', type: 'button', title: 'Later', 'aria-label': 'Later' }, icon('close'));
    this.el = h('div', { class: 'vt-notice vt-glass', role: 'status', 'aria-live': 'polite', hidden: true }, this.text, this.link, this.close);
    this.link.addEventListener('click', () => {
      if (this.url) openRelease(this.url);
      this.hide();
    });
    this.close.addEventListener('click', () => {
      if (this.#version) onDismiss(this.#version);
      this.hide();
    });
    root.append(this.el);
  }

  get isOpen() { return !this.el.hidden; }

  show({ version, url }) {
    this.#version = version;
    this.url = url;
    this.text.textContent = `Vitre ${version} is out`;
    this.el.hidden = false;
  }

  hide() { this.el.hidden = true; }

  dispose() { this.el.remove(); }
}
