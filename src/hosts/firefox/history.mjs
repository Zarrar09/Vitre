import { pageIcon } from './icons.mjs';

// Visited pages through Places' own matching, as the address bar finds them: each word of
// the query must start a word of the title or URL. Read only, best first by frecency.
const MICROSECONDS = 1000;   // Firefox keeps the times of visits in these
// Left out: what was in a frame, and downloads, which have a list of their own.
const NOT_PAGES = ['EMBED', 'DOWNLOAD', 'FRAMED_LINK'];

export class FirefoxHistory {
  #places; #ac;

  constructor(PlacesUtils, Ci, { isPrivate = false } = {}) {
    this.#places = PlacesUtils;
    this.#ac = Ci.mozIPlacesAutoComplete;
    this.kept = !isPrivate;
  }

  get #matching() { return { match: this.#ac.MATCH_BOUNDARY, behavior: this.#ac.BEHAVIOR_HISTORY }; }

  async #ask(sql, values) {
    const db = await this.#places.promiseLargeCacheDBConnection();
    return db.executeCached(sql, values);
  }

  #page(row) {
    const url = row.getResultByName('url');
    return { url, title: row.getResultByName('title') ?? '', icon: pageIcon(url) };
  }

  async search(query, limit = 20) {
    if (!String(query ?? '').trim()) return [];
    const rows = await this.#ask(`
      SELECT h.url, h.title FROM moz_places h
      WHERE h.hidden = 0 AND h.visit_count > 0 AND h.frecency <> 0
        AND AUTOCOMPLETE_MATCH(:query, h.url, h.title, NULL, h.visit_count, h.typed, 0, NULL, :match, :behavior, NULL)
      ORDER BY h.frecency DESC
      LIMIT :limit`, { query, ...this.#matching, limit });
    return rows.map(row => this.#page(row));
  }

  // Both ways go down an index by date, so a part costs the same however long the history is.
  async visits({ query = '', before = null, limit }) {
    if (!this.kept) return { items: [], next: null };
    const until = before ?? Number.MAX_SAFE_INTEGER;
    const rows = query ? await this.#ask(`
      SELECT h.url, h.title, h.last_visit_date AS date FROM moz_places h
      WHERE h.last_visit_date < :until AND h.hidden = 0
        AND AUTOCOMPLETE_MATCH(:query, h.url, h.title, NULL, h.visit_count, h.typed, 0, NULL, :match, :behavior, NULL)
      ORDER BY h.last_visit_date DESC
      LIMIT :limit`, { until, query, ...this.#matching, limit }) : await this.#ask(`
      SELECT h.url, h.title, v.visit_date AS date FROM moz_historyvisits v
      JOIN moz_places h ON h.id = v.place_id
      WHERE v.visit_date < :until AND h.hidden = 0 AND v.visit_type NOT IN (${NOT_PAGES.map(t => Number(this.#places.history.TRANSITIONS[t])).join()})
      ORDER BY v.visit_date DESC
      LIMIT :limit`, { until, limit });
    const date = row => row.getResultByName('date');
    return {
      items: rows.map(row => ({ ...this.#page(row), time: Math.floor(date(row) / MICROSECONDS) })),
      next: rows.length < limit ? null : date(rows.at(-1)),
    };
  }

  remove(url) { return this.#places.history.remove(url); }
  removeSite(host) { return this.#places.history.removeByFilter({ host }); }
  removeBetween(from, to) {
    return this.#places.history.removeVisitsByFilter({ beginDate: new Date(from), endDate: new Date(Math.min(to, Date.now() + 1000)) });
  }
}
