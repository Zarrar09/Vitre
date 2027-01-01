// Tab unload policy. Unload what the user is not using, never what they care about.
// selectUnloads() is a pure function; UnloadScheduler applies it with one timer and no polling.

const FRESH_MS = 5 * 60_000;

// A loading tab is left alone until its page has loaded: the browser only keeps a page for
// an unloaded tab once it has arrived, so unloading a tab still on its way to its first page
// would leave it blank. When the load ends the tab changes and the policy runs again.
export function isProtected(tab, { protectPinned = true } = {}) {
  return tab.active || tab.beside || tab.loading || tab.audible || tab.sharing || (protectPinned && tab.pinned);
}

// How many tabs may stay loaded on a computer with that much memory: with a few hundred megabytes
// a tab, about half of it. The other half is for everything else.
export const roomFor = gigabytes => Math.max(10, Math.round(gigabytes / 4) * 10);

// Returns ids to unload, least recently used first.
// maxLoaded: how many may stay loaded, 0 for any number. freshMs: a tab used less than this ago
// stays even over that number: with more tabs in use than fit, each switch would load a page again
// (issue #226).
// skip: ids that are loaded but must not be picked, such as tabs the browser refused to unload.
export function selectUnloads(tabs, { now, unloadAfterMs, maxLoaded = 0, freshMs = 0, protectPinned = true, skip = null }) {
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
      if (count <= maxLoaded || now - t.lastAccessed < freshMs) break;
      if (out.has(t.id)) continue;
      out.add(t.id);
      count--;
    }
  }
  return candidates.filter(t => out.has(t.id)).map(t => t.id);
}

// Milliseconds until the next loaded, unprotected tab may be unloaded, or null if none. That is when
// it crosses the idle limit, or with too many loaded, when it is no longer fresh.
export function nextCheckDelay(tabs, { now, unloadAfterMs, maxLoaded = 0, freshMs = 0, protectPinned = true, skip = null }) {
  const over = freshMs > 0 && maxLoaded > 0 && tabs.filter(t => !t.discarded).length > maxLoaded;
  const stays = over ? Math.min(unloadAfterMs, freshMs) : unloadAfterMs;
  let soonest = Infinity;
  for (const t of tabs) {
    if (t.discarded || isProtected(t, { protectPinned }) || skip?.has(t.id)) continue;
    soonest = Math.min(soonest, t.lastAccessed + stays - now);
  }
  return soonest === Infinity ? null : Math.max(1000, Math.ceil(soonest));
}

// The browser refuses some tabs: Firefox keeps about: pages, and one with something in it that
// is not saved stays, which only the page can tell, so it is asked when its turn comes. A refused
// tab is left alone until it is used again, which is when its lastAccessed changes. Without this
// the timer would fire every second for that tab.
export class UnloadScheduler {
  #model; #settings; #now; #timers; #room;
  #timer = null;
  #unsubs = [];
  #pending = false;
  #refused = new Map(); // id -> lastAccessed when the browser refused
  #leaving = new Set(); // ids being unloaded: the browser saves a tab first, which takes a moment

  // memory: the computer's, in gigabytes.
  constructor({ model, settings, memory = 8, now = () => Date.now(), timers = globalThis }) {
    this.#room = roomFor(memory);
    this.#model = model;
    this.#settings = settings;
    this.#now = now;
    this.#timers = timers;
    this.#unsubs.push(model.on('change', () => this.#soon()));
    this.#unsubs.push(settings.on('*', ({ key }) => { if (key.startsWith('memory.')) this.#soon(); }));
    this.run();
  }

  #opts() {
    const most = this.#settings.get('memory.maxLoaded');
    return {
      now: this.#now(),
      unloadAfterMs: this.#settings.get('memory.unloadAfter') * 60_000,
      // A number someone chose holds to the letter.
      ...(most ? { maxLoaded: most } : { maxLoaded: this.#room, freshMs: FRESH_MS }),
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

  // Unloads what the policy picks. Resolves to the ids that were actually unloaded.
  async run() {
    this.#timers.clearTimeout(this.#timer);
    this.#timer = null;
    if (!this.#settings.get('memory.unload')) return [];
    const opts = this.#opts();
    const staying = () => this.#model.all().filter(t => !this.#leaving.has(t.id));
    const tabs = staying();
    const ids = selectUnloads(tabs, { ...opts, skip: this.#skip(tabs) });
    const unloading = ids.map(id => this.#unload(id));
    const left = staying();
    const delay = nextCheckDelay(left, { ...opts, skip: this.#skip(left) });
    if (delay != null) this.#timer = this.#timers.setTimeout(() => this.run(), delay);
    const unloaded = await Promise.all(unloading);
    // Another one may have to go in the place of one that stays.
    if (unloaded.includes(false)) this.#soon();
    return ids.filter((_, i) => unloaded[i]);
  }

  async #unload(id) {
    const { lastAccessed } = this.#model.get(id);
    this.#leaving.add(id);
    const unloaded = await Promise.resolve(this.#model.host.discard(id, { careful: true })).catch(() => false);
    this.#leaving.delete(id);
    if (!unloaded) this.#refused.set(id, lastAccessed);
    return unloaded;
  }

  dispose() {
    this.#pending = true;   // no pass starts any more
    this.#timers.clearTimeout(this.#timer);
    for (const u of this.#unsubs) u();
  }
}
