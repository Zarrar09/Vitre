// How Vitre looks, as the settings have it: puts it on the window and tells when it is another one,
// which is a moment after the setting changed where it fades in (look-fade.mjs, issue #309).

import { Emitter } from '../core/emitter.mjs';
import { PARTS, partColours } from '../core/part-colours.mjs';
import { LookFade } from './look-fade.mjs';
import { sceneUrl } from './scenes.mjs';
import { applyTheme, clearTheme } from './theme.mjs';

// What makes it another look all at once. Sizes and colours are tried out by dragging, and follow
// the hand.
const FADES = new Set(['theme', 'background', 'backgroundImage', 'sidebarGlass', 'transparency', 'tint'].map(name => `appearance.${name}`));

export class Look {
  #root; #targets; #settings; #host; #fade; #lessGlass; #off;
  #events = new Emitter('change');

  // targets: what else has the look, outside the root. motion: for the fade.
  constructor({ root, targets = [], settings, host, motion }) {
    this.#root = root;
    this.#targets = [root, ...targets];
    this.#settings = settings;
    this.#host = host;
    this.#fade = new LookFade({ root, motion, still: host.window?.still ? () => host.window.still() : null });
    this.#lessGlass = root.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-transparency: reduce)');
    this.#lessGlass?.addEventListener?.('change', this.#showGlass);
    this.#off = settings.on('*', ({ key }) => { if (key.startsWith('appearance.')) this.#changed(key); });
    for (const el of targets) el.classList.add('vitre-tokens');
    this.#apply();
  }

  on(type, fn) { return this.#events.on(type, fn); }

  #changed(key) {
    if (this.#fade.waits) return;      // what is on its way has this with it
    if (FADES.has(key)) this.#fade.into(() => this.#apply(), () => this.#pictureLoaded());
    else this.#apply();
  }

  #apply() {
    const get = name => this.#settings.get(`appearance.${name}`);
    const values = {
      theme: get('theme'), accent: get('accent'), blur: get('blur'), opacity: get('opacity'), radius: get('radius'),
      transparency: get('transparency'), tint: get('tint'), icons: get('siteIcons'),
      parts: Object.fromEntries(Object.keys(PARTS).map(part => [part, partColours(this.#settings, part)])),
      background: this.#background(),
    };
    for (const el of this.#targets) applyTheme(el, values);
    this.#showGlass();
    this.#events.emit('change');
  }

  // A picture of Vitre's own is shown as the user's photo is, with everything that goes with one.
  #background() {
    const kind = this.#settings.get('appearance.background'), scene = sceneUrl(kind);
    if (scene) return { kind: 'photo', image: scene };
    return { kind, color: this.#settings.get('appearance.backgroundColor'), image: this.#host.files?.imageUrl?.(this.#settings.get('appearance.backgroundImage')) ?? null };
  }

  // Until it is there, Vitre's own background would show.
  async #pictureLoaded() {
    const { kind, image } = this.#background(), { Image } = this.#root.ownerDocument.defaultView;
    if (kind !== 'photo' || !image) return;
    const picture = new Image();
    picture.src = image;
    await picture.decode().catch(() => {});       // one that is gone is no reason to keep the old look
  }

  // How the glass over the background looks (issues #86 and #100): clear or frosted, or solid with
  // reduced transparency.
  #showGlass = () => {
    if (!this.#host.window) return;
    const wanted = this.#settings.get('appearance.transparency');
    const solid = wanted === 'reduced' || (wanted === 'system' && !!this.#lessGlass?.matches);
    this.#root.dataset.vtBackdrop = this.#host.window.setBackdrop(solid ? 'solid' : this.#settings.get('appearance.sidebarGlass'));
  };

  dispose() {
    this.#off();
    this.#fade.dispose();
    this.#lessGlass?.removeEventListener?.('change', this.#showGlass);
    for (const el of this.#targets) clearTheme(el);
    for (const el of this.#targets.slice(1)) el.classList.remove('vitre-tokens');
    delete this.#root.dataset.vtBackdrop;
  }
}
