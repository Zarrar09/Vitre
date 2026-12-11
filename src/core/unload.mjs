// Tab unload policy. Unload what the user is not using, never what they care about.
// selectUnloads() is a pure function; UnloadScheduler applies it with one timer and no polling.

// A loading tab is left alone until its page has loaded: the browser only keeps a page for
// an unloaded tab once it has arrived, so unloading a tab still on its way to its first page
// would leave it blank. When the load ends the tab changes and the policy runs again.
export function isProtected(tab, { protectPinned = true } = {}) {
  return tab.active || tab.loading || tab.audible || tab.sharing || tab.hasFormInput || (protectPinned && tab.pinned);
}

// Returns ids to unload, least recently used first.
// skip: ids that are loaded but must not be picked, such as tabs the browser refused to unload.
export function selectUnloads(tabs, { now, unloadAfterMs, maxLoaded = 0, protectPinned = true, skip = null }) {
  const loaded = tabs.filter(t => !t.discarded);
  const candidates = loaded
    .filter(t => !isProtected(t, { protectPinned }) && !skip?.has(t.id))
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
export function nextCheckDelay(tabs, { now, unloadAfterMs, protectPinned = true, skip = null }) {
  let soonest = Infinity;
  for (const t of tabs) {
    if (t.discarded || isProtected(t, { protectPinned }) || skip?.has(t.id)) continue;
    soonest = Math.min(soonest, t.lastAccessed + unloadAfterMs - now);
  }
  return soonest === Infinity ? null : Math.max(1000, Math.ceil(soonest));
}

// Browsers can refuse to unload a tab (Firefox keeps about: pages and tabs with an
// unload prompt). A refused tab is left alone until it is used again, which is when its
// lastAccessed changes. Without this the timer would fire every second for that tab.
export class UnloadScheduler {
  #model; #settings; #now; #timers;
  #timer = null;
  #unsubs = [];
  #pending = false;
  #refused = new Map(); // id -> lastAccessed when the browser refused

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

  #skip(tabs) {
    const skip = new Set();
    for (const t of tabs) {
      if (!this.#refused.has(t.id)) continue;
      if (this.#refused.get(t.id) === t.lastAccessed && !t.discarded) skip.add(t.id);
      else this.#refused.delete(t.id);
    }
    for (const id of this.#refused.keys()) if (!this.#model.get(id)) this.#refused.delete(id);
    return skip;
  }

  // Unloads what the policy picks and returns the ids that were actually unloaded.
  run() {
    this.#timers.clearTimeout(this.#timer);
    this.#timer = null;
    if (!this.#settings.get('memory.unload')) return [];
    const opts = this.#opts();
    const tabs = this.#model.list();
    const ids = selectUnloads(tabs, { ...opts, skip: this.#skip(tabs) });
    const done = [];
    for (const id of ids) {
      const before = this.#model.get(id);
      this.#model.host.discard(id);
      const after = this.#model.get(id);
      if (after && !after.discarded) this.#refused.set(id, before.lastAccessed);
      else done.push(id);
    }
    const now = this.#model.list();
    const delay = nextCheckDelay(now, { ...opts, skip: this.#skip(now) });
    if (delay != null) this.#timer = this.#timers.setTimeout(() => this.run(), delay);
    return done;
  }

  dispose() {
    this.#timers.clearTimeout(this.#timer);
    for (const u of this.#unsubs) u();
  }
}
