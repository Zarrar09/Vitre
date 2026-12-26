// The tabs in the notch's playing section (issues #115 and #297). A tab is there while it can be
// heard, and gone once it is silent. Two stay a while longer: one that was paused in the notch, so
// that it can be played again where it was paused, and one someone is looking at.

const PAUSED_MS = 5 * 60000;

export const isHeard = tab => tab.audible && !tab.muted;

export class PlayedTabs {
  #played = new Map();   // tab id -> { url, silent, until }, oldest first; until: how long it stays silent

  // Its controls in the notch were used.
  told(id, action, now = Date.now()) {
    const tab = this.#played.get(id);
    if (tab && action === 'pause') tab.until = now + PAUSED_MS;
    else if (tab && action === 'play') tab.until = 0;
  }

  // The ids of those that stay, oldest first. held: they are being looked at, so none goes.
  among(tabs, { now = Date.now(), held = false } = {}) {
    const byId = new Map(tabs.map(t => [t.id, t]));
    for (const [id, played] of this.#played) {
      const tab = byId.get(id);
      if (tab?.url !== played.url) { this.#played.delete(id); continue; }
      const silent = !isHeard(tab);
      if (played.silent && !silent) played.until = 0;   // played again
      played.silent = silent;
      if (silent && !held && now >= played.until) this.#played.delete(id);
    }
    for (const t of tabs) if (isHeard(t) && !this.#played.has(t.id)) this.#played.set(t.id, { url: t.url, silent: false, until: 0 });
    return [...this.#played.keys()];
  }
}
