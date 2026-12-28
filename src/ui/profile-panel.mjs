// What the picture at the foot of the sidebar opens (issue #285): the profile in use, the others to go
// to, a new one, and the menu that the button opened before there were profiles.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { Popover } from './popover.mjs';
import { toggle } from './setting-controls.mjs';
import { panePet, profileFace, profilePane, wakePet } from './profile-pane.mjs';

const ROW = 3;             // of the others beside each other

export class ProfilePanel {
  #profiles; #own; #motion; #does; #popover;
  #anchor = null;

  // own: the profile in use (own-profile.mjs). does: { edit(profile, all), make(all), menu() }.
  constructor({ profiles, own, motion, root, does }) {
    this.#profiles = profiles;
    this.#own = own;
    this.#motion = motion;
    this.#does = does;
    this.el = h('div', { class: 'vt-profiles', 'aria-label': 'Profiles' });
    root.append(this.el);
    this.#popover = new Popover({ el: this.el, motion, onClose: () => { this.#anchor = null; } });
  }

  get isOpen() { return this.#popover.isOpen; }

  async toggle(anchor) {
    if (this.isOpen || this.#anchor) { this.close(); return; }
    this.#anchor = anchor;
    const all = (await this.#profiles.read()).map(p => (p.current ? this.#own.of(p) : p));
    if (this.#anchor !== anchor) return;
    this.#draw(all);
    this.#popover.open(anchor);
    this.el.focus({ preventScroll: true });
  }

  close(options) {
    this.#anchor = null;
    this.#popover.close(options);
  }

  #draw(all) {
    const own = all.find(p => p.current), others = all.filter(p => p !== own);
    const row = (glyph, text, run) => h('button', { class: 'vt-profiles-row', type: 'button', onclick: () => { this.close(); run(); } }, icon(glyph), h('span', { text }));
    this.el.replaceChildren(...[
      h('div', { class: 'vt-profiles-own' },
        h('span', { class: 'vt-pane-face' }, profileFace(own)),
        h('strong', { dir: 'auto', text: own.name }),
        h('button', { class: 'vt-tool-btn', type: 'button', text: 'Edit', onclick: () => { this.close(); this.#does.edit(own, all); } })),
      others.length ? h('div', { class: 'vt-profiles-others', 'data-count': Math.min(others.length, ROW) }, ...others.map(p => this.#other(p))) : null,
      row('plus', 'New profile', () => this.#does.make(all)),
      row('more', 'Menu', () => this.#does.menu()),
      others.length ? this.#asks() : null,
    ].filter(Boolean));
  }

  #other(profile) {
    const pet = panePet(profile);
    let sleeps = null;
    const wake = () => { sleeps ??= wakePet(pet, this.#motion); }, sleep = () => { sleeps?.(); sleeps = null; };
    return h('button', { class: 'vt-profiles-one', type: 'button', 'aria-label': `Open ${profile.name}`, title: profile.name,
      onclick: () => { this.close(); this.#profiles.open(profile.id); },
      onpointerenter: wake, onpointerleave: sleep, onfocus: wake, onblur: sleep },
    h('span', { class: 'vt-profiles-pane' }, profilePane(profile, { bare: true }), pet), h('span', { class: 'vt-profiles-name', dir: 'auto', text: profile.name }));
  }

  #asks() {
    const asks = toggle({ pick: on => this.#profiles.setAsks(on) });
    asks.update(this.#profiles.asks);
    return h('label', { class: 'vt-profiles-asks' }, h('span', { text: 'Ask at every start' }), asks.el);
  }

  dispose() { this.#popover.dispose(); }
}
