// Has the browser's processes give back the memory they only keep in case it is wanted again (issue
// #380). An ad blocker holds on to what it took to build its lists, and a page to what it took to
// load: on real sites that is a quarter of everything. Nothing is lost by it and nothing loads again,
// but it takes a process a moment, so it is never one that somebody is looking at or listening to.
// selectTidy() is a pure function; Tidier applies it.

const FIRST_MS = 75_000;          // after the start: an ad blocker has its lists by then
const EVERY_MS = 4 * 60_000;      // while the computer is in use
const AWAY_MS = 60_000;           // without a touch nobody is there, and it may be any of them
const SETTLE_MS = 4000;           // until what was given back shows

const WORTH_MB = 40;              // one that holds less has little to give
const GROWN = 1.2, GROWN_MB = 15; // since the last time, both, before it is asked again

// processes: what ProcessHost.list() gives. marks: id -> what each held after the last time.
export function selectTidy(processes, { marks, isAway }) {
  return processes.filter(({ id, mb, isSeen, isBusy }) => {
    if (isBusy || (isSeen && !isAway)) return false;
    const mark = marks.get(id);
    return mark === undefined ? mb >= WORTH_MB : mb >= Math.max(mark * GROWN, mark + GROWN_MB);
  }).map(({ id }) => id);
}

export class Tidier {
  #processes; #timers; #off;
  #marks = new Map();
  #timer = null;
  #running = null;
  #isAway = false;
  #isOver = false;

  // processes: a ProcessHost, see host.mjs.
  constructor({ processes, timers = globalThis }) {
    this.#processes = processes;
    this.#timers = timers;
    this.#off = processes.onAway(AWAY_MS, isAway => {
      this.#isAway = isAway;
      if (isAway) this.run(); else this.#next(EVERY_MS);
    });
    this.#next(FIRST_MS);
  }

  // Resolves to the ids of those that were asked.
  run() { return this.#running ??= this.#round().finally(() => { this.#running = null; if (!this.#isAway) this.#next(EVERY_MS); }); }

  async #round() {
    this.#timers.clearTimeout(this.#timer);
    const processes = await this.#processes.list(), there = new Set(processes.map(({ id }) => id));
    for (const id of this.#marks.keys()) if (!there.has(id)) this.#marks.delete(id);
    const ids = selectTidy(processes, { marks: this.#marks, isAway: this.#isAway });
    if (!ids.length) return ids;
    await Promise.all(ids.map(id => this.#processes.tidy(id)));
    await new Promise(done => this.#timers.setTimeout(done, SETTLE_MS));
    for (const { id, mb } of await this.#processes.list()) if (ids.includes(id)) this.#marks.set(id, mb);
    return ids;
  }

  #next(ms) {
    this.#timers.clearTimeout(this.#timer);
    if (!this.#isOver) this.#timer = this.#timers.setTimeout(() => this.run(), ms);
  }

  dispose() {
    this.#isOver = true;
    this.#off();
    this.#timers.clearTimeout(this.#timer);
  }
}
