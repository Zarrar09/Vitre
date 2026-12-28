// Where a profile is made, changed and deleted (issue #285): its pane as it will be, and beside it what
// it is made of. In a browser window, and in the one that asks which profile to open.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { Sheet } from './sheet.mjs';
import { keepTabIn } from './tab-loop.mjs';
import { petPicture } from './pet-tiles.mjs';
import { segments } from './setting-controls.mjs';
import { keepProfile } from './own-profile.mjs';
import { lightVars, panePet, profilePane, wakePet } from './profile-pane.mjs';
import { LIGHTS, NAME_LENGTH, cleanName, freeLight, freePet, initialsOf } from '../core/profiles.mjs';
import { PET_NAMES } from '../core/pet.mjs';
import { pictureKind } from '../core/profile-picture.mjs';

const SOON = 'picture-0.webp';     // stands for a photo until it is kept, which gives it its name
const PICTURES = [['pet', 'Pet'], ['initials', 'Initials'], ['photo', 'Photo']];

export class ProfileEditor {
  #profiles; #files; #motion; #sheet; #done;
  #profile = null;           // the one that is changed, or null for a new one
  #name = ''; #look = null; #photo = null; #chosen = null; #like = null;
  #sleeps = () => {};
  #shows = [];               // each of the choices, to say which is taken

  // done({ id, name, look, photo, isNew }) or done(null) after one was deleted.
  constructor({ profiles, files, motion, root, done }) {
    this.#profiles = profiles;
    this.#files = files;
    this.#motion = motion;
    this.#done = done;
    this.box = h('div', { class: 'vt-profile-box vt-glass', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'vt-profile-title' });
    this.el = h('div', { class: 'vt-profile-veil', hidden: true }, this.box);
    this.#sheet = new Sheet({ el: this.el, panel: this.box, motion, from: 'scale(0.96)', gone: () => this.#clear() });
    keepTabIn(this.box);
    this.el.addEventListener('keydown', e => this.#onKey(e));
    root.append(this.el);
  }

  get isOpen() { return this.#sheet.isOpen; }

  // profile: the one to change, or null for a new one. all: those there are.
  open(profile, all) {
    this.#profile = profile;
    this.#name = profile?.name ?? '';
    this.#look = profile ? { ...profile.look } : { light: freeLight(all), pet: freePet(all), picture: '' };
    this.#photo = profile?.photo ?? null;
    this.#chosen = null;
    this.#like = null;
    this.#draw(all);
    this.#sheet.open(this.nameEl);
    if (profile) this.nameEl.select();
  }

  close() { this.#sheet.close(); }

  #clear() {
    this.#sleeps();
    this.#sleeps = () => {};
    this.#drop();
    this.box.replaceChildren();
    this.#shows = [];
  }

  // ---- The window

  #draw(all) {
    const isNew = !this.#profile, own = all.find(p => p.current) ?? all.find(p => p.last) ?? all[0];
    this.paneEl = h('div', { class: 'vt-profile-live' });
    this.nameEl = h('input', { id: 'vt-profile-name', type: 'text', maxlength: NAME_LENGTH, value: this.#name, spellcheck: 'false', autocomplete: 'off', oninput: () => { this.#name = this.nameEl.value; this.#show(); } });
    this.noteEl = h('span', { class: 'vt-profile-note', role: 'status' });
    this.okEl = h('button', { class: 'vt-tool-btn vt-tool-primary', type: 'button', text: isNew ? 'Create' : 'Save', onclick: () => this.#keep() });
    const like = isNew ? segments({ id: 'vt-profile-like', label: 'Settings', choices: [['', 'Start fresh'], [String(own.id), `Copy from ${own.name}`]], pick: value => { this.#like = value === '' ? null : Number(value); } }) : null;
    like?.update('');
    this.#shows = [];
    this.box.replaceChildren(
      h('header', { class: 'vt-profile-head' }, h('h2', { id: 'vt-profile-title', text: isNew ? 'New profile' : 'Edit profile' }),
        h('button', { class: 'vt-icon-button', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => this.close() }, icon('close'))),
      h('div', { class: 'vt-profile-two' }, this.paneEl, h('div', { class: 'vt-profile-parts' },
        h('div', {}, h('label', { for: 'vt-profile-name', text: 'Name' }), this.nameEl),
        this.#part('Picture', this.#pictures()),
        this.#part('Light', this.#choices('light', 'vt-profile-light', Object.entries(LIGHTS).map(([light, { name }]) => ({ value: light, name, style: lightVars(light) })))),
        this.#part('Pet', this.#choices('pet', 'vt-profile-pet', [...Object.entries(PET_NAMES).map(([pet, name]) => ({ value: pet, name, picture: petPicture(pet) })), { value: 'none', name: 'No pet', picture: icon('close') }])),
        like ? this.#part('Settings', like.el) : null)),
      h('footer', { class: 'vt-profile-foot' },
        !isNew && all.length > 1 ? h('button', { class: 'vt-tool-btn vt-profile-delete', type: 'button', text: 'Delete profile', onclick: () => this.#askToDelete() }) : null,
        this.noteEl, h('button', { class: 'vt-tool-btn', type: 'button', text: 'Cancel', onclick: () => this.close() }), this.okEl));
    this.#show();
  }

  #part(title, control) { return h('div', { role: 'group', 'aria-label': title }, h('span', { class: 'vt-profile-part', text: title }), control); }

  #choices(part, cls, choices) {
    const els = choices.map(({ value, name, style = null, picture = null }) => h('button', { class: `vt-profile-choice ${cls}`, type: 'button', title: name, 'aria-label': name, style, 'data-value': value,
      onclick: () => { this.#look = { ...this.#look, [part]: value }; this.#show(); } }, picture));
    this.#shows.push(() => { for (const el of els) el.setAttribute('aria-pressed', String(el.dataset.value === this.#look[part])); });
    return h('div', { class: 'vt-profile-choices' }, ...els);
  }

  #pictures() {
    const { el, update } = segments({ id: 'vt-profile-picture', label: 'Picture', choices: this.#files?.pickSquare ? PICTURES : PICTURES.slice(0, 2), pick: kind => this.#pickPicture(kind) });
    // A photo that is there already can be changed for another.
    el.addEventListener('click', e => { if (e.target.value === 'photo' && pictureKind(this.#look.picture) === 'photo') this.#pickPicture('photo'); });
    this.#shows.push(() => { const kind = pictureKind(this.#look.picture); update(kind === 'none' ? 'pet' : kind); });
    return el;
  }

  async #pickPicture(kind) {
    if (kind !== 'photo') { this.#look = { ...this.#look, picture: kind === 'pet' ? '' : initialsOf(this.#name) }; this.#show(); return; }
    try {
      const chosen = await this.#files.pickSquare();
      if (chosen && this.isOpen) {
        this.#drop();
        this.#chosen = chosen;
        this.#photo = URL.createObjectURL(chosen);
        this.#look = { ...this.#look, picture: SOON };
      }
    } catch (e) { this.#say(e?.reason ?? 'Could not use that file'); }
    if (this.isOpen) this.#show();
  }

  // The address of a photo that was chosen here is let go of.
  #drop() {
    if (this.#chosen) URL.revokeObjectURL(this.#photo);
    this.#chosen = null;
  }

  get #now() { return { name: cleanName(this.#name), look: this.#look, photo: pictureKind(this.#look.picture) === 'photo' ? this.#photo : null }; }

  #show() {
    if (pictureKind(this.#look.picture) === 'initials') this.#look = { ...this.#look, picture: initialsOf(this.#name) };
    for (const show of this.#shows) show();
    const { look } = this, now = this.#now, pet = panePet(now);
    this.#sleeps();
    this.paneEl.replaceChildren(profilePane(now), ...(pet ? [pet] : []));
    this.#sleeps = wakePet(pet, this.#motion);
    for (const [name, value] of Object.entries(lightVars(look.light))) this.el.style.setProperty(name, value);
    this.okEl.disabled = !now.name;
  }

  get look() { return this.#look; }

  #say(text) { this.noteEl.textContent = text; }

  // ---- What it does

  async #keep() {
    const now = this.#now;
    if (!now.name || this.okEl.disabled) return;
    this.okEl.disabled = true;
    const chosen = now.photo ? this.#chosen : null, isNew = !this.#profile;
    try {
      const id = await keepProfile(this.#profiles, { ...now, id: this.#profile?.id ?? null, like: this.#like, chosen });
      this.#done({ ...now, id: isNew ? id : this.#profile.id, isNew });
      this.close();
    } catch (e) {
      console.error('Vitre: keeping a profile', e);
      this.#say(e?.reason ?? 'That did not work. Try once more.');
      this.okEl.disabled = false;
    }
  }

  #askToDelete() {
    const { id, name } = this.#profile, back = [...this.box.children], hadFocus = this.el.ownerDocument.activeElement;
    const stay = () => { this.box.removeAttribute('data-asks'); this.box.replaceChildren(...back); hadFocus?.focus(); this.#asking = null; };
    const note = h('span', { class: 'vt-profile-note', role: 'status' });
    const no = h('button', { class: 'vt-tool-btn', type: 'button', text: 'Cancel', onclick: stay });
    const yes = h('button', { class: 'vt-tool-btn vt-profile-gone', type: 'button', text: 'Delete', onclick: async () => {
      yes.disabled = true;
      try {
        await this.#profiles.remove(id);
        this.#asking = null;
        this.box.removeAttribute('data-asks');
        this.#done(null);
        this.close();
      } catch (e) {
        note.textContent = e?.reason ?? 'That did not work';
        yes.disabled = false;
      }
    } });
    this.box.setAttribute('data-asks', '');
    this.box.replaceChildren(
      h('header', { class: 'vt-profile-head' }, h('h2', { id: 'vt-profile-title', text: `Delete ${name}?` })),
      h('p', { text: 'Its tabs, bookmarks, history and passwords are deleted from this computer.' }),
      h('footer', { class: 'vt-profile-foot' }, note, no, yes));
    this.#asking = stay;
    no.focus();
  }
  #asking = null;            // goes back from that question

  #onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (this.#asking) this.#asking(); else this.close();
    } else if (e.key === 'Enter' && e.target === this.nameEl) this.#keep();
  }

  dispose() {
    this.#clear();
    this.el.remove();
  }
}
