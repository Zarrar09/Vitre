// What is shown after Vitre closed by accident (issue #333): what was open then, to bring back all of
// it or some, and something to do while you get over it. Enter is enough to have everything back.

import { brief, siteOf } from '../core/address.mjs';
import { wordsOf } from '../core/crash-note.mjs';
import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { softEdges } from './soft-edges.mjs';

const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

export class ComeBack {
  #boxes; #tabs; #does;

  // tabs: tabsOf() in core/comeback.mjs. again: it happened more than once in a row. pet: its name,
  // or ''. game: what is above the words. report: { note, send() }, or null for nobody to tell.
  // does: { restore(tabs), fresh() }.
  constructor({ tabs, again = false, pet = '', game, report = null, does }) {
    this.#tabs = tabs;
    this.#does = does;
    const windows = new Set(tabs.map(tab => tab.window)).size;
    this.#boxes = tabs.map(tab => h('input', { type: 'checkbox', checked: true, onchange: () => this.#update() }));
    const rows = tabs.flatMap((tab, i) => [
      windows > 1 && tab.index === 0 ? h('div', { class: 'vt-cb-window', text: `Window ${tab.window + 1}` }) : null, this.#row(tab, this.#boxes[i])]).filter(Boolean);
    this.listEl = h('div', { class: 'vt-cb-list', role: 'group', 'aria-label': 'What was open' }, ...rows);
    this.backEl = h('button', { class: 'vt-tool-btn vt-tool-primary', type: 'button', onclick: () => this.restore() });
    this.allEl = h('button', { class: 'vt-cb-all', type: 'button', onclick: () => this.#all() });
    this.el = h('main', { class: 'vt-comeback vt-glass' }, game,
      h('h1', { text: again ? 'It happened again' : 'That was not supposed to happen' }),
      h('p', { text: this.#words(again, pet) }),
      this.listEl,
      h('div', { class: 'vt-cb-foot' }, this.backEl, h('button', { class: 'vt-tool-btn', type: 'button', text: 'Start fresh', onclick: does.fresh }),
        h('span', { class: 'vt-cb-count', text: `${count(tabs.length, 'tab')}${windows > 1 ? ` in ${windows} windows` : ''}` }), this.allEl),
      report && this.#report(report));
    softEdges(this.listEl);
    this.#update();
  }

  restore() {
    const kept = this.#tabs.filter((_, i) => this.#boxes[i].checked);
    if (kept.length) this.#does.restore(kept);
  }

  // One press sends what stands beside it, and nothing goes without one (issue #444).
  #report({ note, send }) {
    const words = h('span', { text: `Sends only this: ${wordsOf(note)}.`, role: 'status' });
    const button = h('button', { class: 'vt-cb-tell', type: 'button', text: 'Tell us it crashed', onclick: async () => {
      button.disabled = true;
      try {
        await send();
        words.textContent = 'Sent. Thank you, this helps to find it.';
        button.remove();
      } catch {
        words.textContent = 'That did not go through. Are you online?';
        button.textContent = 'Try again';
        button.disabled = false;
      }
    } });
    return h('div', { class: 'vt-cb-report' }, words, button);
  }

  #words(again, pet) {
    if (again) return 'Vitre closed twice in a row. If you think one of these pages is behind it, leave it out this time.';
    return `Vitre closed all at once. Your tabs are safe${pet ? `, and the ${pet} has already moved on` : ''}.`;
  }

  #row(tab, box) {
    const img = h('img', { alt: '', draggable: 'false' });
    showSiteIcon(img, tab);
    return h('label', { class: 'vt-cb-tab', title: brief(tab.url) }, h('span', { class: 'vt-cb-box' }, box, icon('check')), img, h('span', { class: 'vt-cb-title', text: tab.title }), h('span', { class: 'vt-cb-site', text: siteOf(tab.url) }));
  }

  #all() {
    const on = !this.#boxes.some(box => box.checked);
    for (const box of this.#boxes) box.checked = on;
    this.#update();
  }

  #update() {
    const kept = this.#boxes.filter(box => box.checked).length;
    this.backEl.textContent = kept ? `Bring back ${count(kept, 'tab')}` : 'Bring back';
    this.backEl.disabled = !kept;
    this.allEl.textContent = kept ? 'Leave all out' : 'Take all';
  }
}
