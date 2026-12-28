// The profile in use, in step with its settings (issue #285): the pet on its pane is the one on its
// notch, and its picture the one on its button. Whichever of the two is changed, here, in another window
// or by another profile, the other follows.

import { profileBadge } from './profile-badge.mjs';

const PET = 'notch.pet', PICTURE = 'profile.picture';
const TELLS_AFTER_MS = 600;      // of the last change, as somebody may be trying them all

// Keeps a profile that was made or changed, with the badge that goes with it. id: null for a new one,
// which starts with the settings of like. photo: the address of its picture where that is a photo.
// chosen: that photo as a Blob where it is a new one.
export async function keepProfile(profiles, { id = null, like = null, name, look, photo = null, chosen = null }) {
  const badge = await profileBadge({ name, look, photo }).catch(() => null);
  const wanted = { name, look, photo: chosen, badge };
  return id === null ? profiles.create({ ...wanted, like }) : profiles.update(id, wanted);
}

export class OwnProfile {
  #profiles; #settings; #files; #unsubs;
  #soon = 0;

  constructor({ profiles, settings, files = null }) {
    this.#profiles = profiles;
    this.#settings = settings;
    this.#files = files;
    this.#unsubs = [
      profiles.on('change', () => this.#follow()),
      ...[PET, PICTURE].map(key => settings.on(key, () => { if (profiles.shared) this.#later(); })),
    ];
    if (profiles.shared) this.#follow();
  }

  // It as it is right now: what is kept of it, with what its settings say.
  of(profile) {
    const picture = this.#settings.get(PICTURE);
    return { ...profile, look: { ...profile.look, pet: this.#settings.get(PET), picture }, photo: this.#files?.pictureUrl?.(picture) ?? null };
  }

  // It was changed by hand (profile-editor.mjs), and is kept: the settings follow. It knows a photo by
  // the name that the host gave it.
  async changed({ id }) {
    const own = await this.#read();
    if (own?.id === id) this.#take(own.look);
  }

  #take({ pet, picture }) {
    this.#settings.set(PET, pet);
    this.#settings.set(PICTURE, picture);
  }

  async #read() { return (await this.#profiles.read()).find(p => p.current) ?? null; }

  // It may have been changed while it was closed, or from another profile. What was changed here in the
  // meantime counts for more.
  async #follow() {
    if (this.#soon) return;
    const own = await this.#read();
    if (!own || this.#soon) return;
    if (!own.known) { this.#later(); return; }
    this.#take(own.look);
  }

  #later() {
    clearTimeout(this.#soon);
    this.#soon = setTimeout(async () => {
      const own = await this.#read(), now = own && this.of(own);
      this.#soon = 0;
      if (!own || (own.known && now.look.pet === own.look.pet && now.look.picture === own.look.picture)) return;
      await keepProfile(this.#profiles, now);
    }, TELLS_AFTER_MS);
  }

  dispose() {
    clearTimeout(this.#soon);
    for (const off of this.#unsubs) off();
  }
}
