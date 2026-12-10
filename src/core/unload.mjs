// Tab unload policy. Unload what the user is not using, never what they care about.
// selectUnloads() is a pure function; UnloadScheduler applies it with one timer and no polling.

export function isProtected(tab, { protectPinned = true } = {}) {
  return tab.active || tab.audible || tab.sharing || tab.hasFormInput || (protectPinned && tab.pinned);
}

// Returns ids to unload, least recently used first.
export function selectUnloads(tabs, { now, unloadAfterMs, maxLoaded = 0, protectPinned = true }) {
  const loaded = tabs.filter(t => !t.discarded);
  const candidates = loaded
    .filter(t => !isProtected(t, { protectPinned }))
    .sort((a, b) => a.lastAccessed - b.lastAccessed);
  const out = new Set();
  for (const t of candidates) {
    if (now - t.lastAccessed >= unloadAfterMs) out.add(t.id);
  }
  if (maxLoaded > 0) {
    let count = loaded.length - out.size;
    for (const t of candidates) {
      if (count <= maxLoaded) break;
      if (out.has(t.id)) continue;
      out.add(t.id);
      count--;
    }
  }
  return candidates.filter(t => out.has(t.id)).map(t => t.id);
}

// Milliseconds until the next loaded, unprotected tab crosses the idle limit, or null if none.
export function nextCheckDelay(tabs, { now, unloadAfterMs, protectPinned = true }) {
  let soonest = Infinity;
  for (const t of tabs) {
    if (t.discarded || isProtected(t, { protectPinned })) continue;
    soonest = Math.min(soonest, t.lastAccessed + unloadAfterMs - now);
  }
  return soonest === Infinity ? null : Math.max(1000, Math.ceil(soonest));
}

export class UnloadScheduler {
  #model; #settings; #now; #timers;
  #timer = null;
  #unsubs = [];
  #pending = false;

  constructor({ model, settings, now = () => Date.now(), timers = globalThis }) {
    this.#model = model;
    this.#settings = settings;
    this.#now = now;
    this.#timers = timers;
    this.#unsubs.push(model.on('change', () => this.#soon()));
    this.#unsubs.push(settings.on('*', ({ key }) => { if (key.startsWith('memory.')) this.#soon(); }));
    this.run();
  }

  #opts() {
    return {
      now: this.#now(),
      unloadAfterMs: this.#settings.get('memory.unloadAfter') * 60_000,
      maxLoaded: this.#settings.get('memory.maxLoaded'),
      protectPinned: this.#settings.get('memory.protectPinned'),
    };
  }

  // Coalesce bursts of tab events into a single pass.
  #soon() {
    if (this.#pending) return;
    this.#pending = true;
    queueMicrotask(() => { this.#pending = false; this.run(); });
  }

  run() {
    this.#timers.clearTimeout(this.#timer);
    this.#timer = null;
    if (!this.#settings.get('memory.unload')) return [];
    const opts = this.#opts();
    const tabs = this.#model.list();
    const ids = selectUnloads(tabs, opts);
    for (const id of ids) this.#model.host.discard(id);
    const delay = nextCheckDelay(this.#model.list(), opts);
    if (delay != null) this.#timer = this.#timers.setTimeout(() => this.run(), delay);
    return ids;
  }

  dispose() {
    this.#timers.clearTimeout(this.#timer);
    for (const u of this.#unsubs) u();
  }
}
