// What is in a profile of a Firefox on this computer (issue #277). It is read from copies of its
// files: that works while Firefox is open, takes in what it has not yet put in the files proper,
// and leaves everything there as it is. The copies are gone as soon as they are read.

import { iconsFor } from '../../core/firefox-icons.mjs';
import { loginOpener } from '../../core/firefox-logins.mjs';

const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs');

const AES_KEY = 0x1f;           // CKK_AES, what Firefox calls such a key in its store
const AT_ONCE = 200;            // icons read in one go
const DRAWN = 65535;            // the width it gives an SVG, which cannot be brought as it is
const EMBED = 4, FRAMED = 8, RELOAD = 9, LINK = 1;   // kinds of visits

const milliseconds = micro => Math.floor((micro ?? 0) / 1000);
const bytesOf = value => (typeof value === 'string' ? Uint8Array.from(value, c => c.charCodeAt(0)) : Uint8Array.from(value));
const numberIn = value => Number.parseInt(Array.from(bytesOf(value), byte => byte.toString(16).padStart(2, '0')).join(''), 16);

export class FirefoxProfile {
  #dir;

  constructor(dir) { this.#dir = dir; }

  has(name) { return IOUtils.exists(PathUtils.join(this.#dir, name)); }

  async lastUsed() { return (await IOUtils.stat(PathUtils.join(this.#dir, 'places.sqlite'))).lastModified; }

  // Its bookmarks, as bookmarkTrees takes them (core/firefox-bookmarks.mjs).
  async bookmarks() {
    const rows = await this.#rows('places.sqlite', `SELECT b.id, b.parent, b.type, b.guid, b.title, b.dateAdded AS added, p.url
      FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk ORDER BY b.parent, b.position`,
    ['id', 'parent', 'type', 'guid', 'title', 'url', 'added']);
    return rows.map(row => ({ ...row, added: new Date(milliseconds(row.added)) }));
  }

  // [{ url, title, visits: [{ date, transition }] }] since a time, the newest first.
  async pages(since) {
    const visits = await this.#rows('places.sqlite', `SELECT p.url, p.title, v.visit_date AS date, v.visit_type AS kind
      FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id
      WHERE v.visit_date > ${Math.floor(since) * 1000} AND p.hidden = 0 AND v.visit_type NOT IN (${EMBED}, ${FRAMED}) ORDER BY v.visit_date DESC`,
    ['url', 'title', 'date', 'kind']);
    const pages = new Map();
    for (const { url, title, date, kind } of visits) {
      if (!pages.has(url)) pages.set(url, { url, title: title || undefined, visits: [] });
      pages.get(url).visits.push({ date: new Date(milliseconds(date)), transition: kind === RELOAD ? LINK : kind });
    }
    return [...pages.values()];
  }

  // The icons of these pages: [{ uri, faviconData }], as Firefox's importer takes them.
  async icons(urls) {
    if (!(await this.has('favicons.sqlite'))) return [];
    return this.#open('favicons.sqlite', async db => {
      const chosen = iconsFor(urls, {
        own: await rowsOf(db, `SELECT p.page_url AS page, i.id, i.width FROM moz_pages_w_icons p
          JOIN moz_icons_to_pages m ON m.page_id = p.id JOIN moz_icons i ON i.id = m.icon_id WHERE i.width < ${DRAWN}`, ['page', 'id', 'width']),
        shared: await rowsOf(db, `SELECT icon_url AS icon, id, width FROM moz_icons WHERE root = 1 AND width < ${DRAWN}`, ['icon', 'id', 'width']),
      });
      const ids = [...new Set(chosen.values())], data = new Map();
      for (let at = 0; at < ids.length; at += AT_ONCE) {
        for (const icon of await rowsOf(db, `SELECT id, data FROM moz_icons WHERE id IN (${ids.slice(at, at + AT_ONCE).join()})`, ['id', 'data'])) data.set(icon.id, icon.data);
      }
      return [...chosen].filter(([, id]) => data.get(id)?.length).map(([url, id]) => ({ uri: Services.io.newURI(url), faviconData: data.get(id) }));
    });
  }

  // [{ fieldname, value, timesUsed, firstUsed, lastUsed }]
  formEntries() {
    return this.#rows('formhistory.sqlite', 'SELECT fieldname, value, timesUsed, firstUsed, lastUsed FROM moz_formhistory', ['fieldname', 'value', 'timesUsed', 'firstUsed', 'lastUsed']);
  }

  // The ids of the extensions that are on and come from Mozilla's site for them. One from elsewhere
  // says where its updates are, and Firefox's own are kept apart.
  async extensions() {
    if (!(await this.has('extensions.json'))) return [];
    const { addons = [] } = await IOUtils.readJSON(PathUtils.join(this.#dir, 'extensions.json'));
    return addons.filter(a => a.type === 'extension' && a.location === 'app-profile' && a.active && !a.updateURL).map(({ id }) => id);
  }

  // Whether it has any that can be read. With a primary password they cannot.
  async hasOpenLogins() {
    try {
      return !!(await this.#lockedLogins());
    } catch (error) {
      console.error('Vitre: the passwords of Firefox cannot be read', error);
      return false;
    }
  }

  // As Firefox's importer takes them. One that cannot be opened is left out, and the others come along.
  async logins() {
    const { locked, open } = await this.#lockedLogins(), logins = [];
    for (const l of locked) {
      try {
        const [username, password] = await Promise.all([open(l.encryptedUsername), open(l.encryptedPassword)]);
        logins.push({
          username, password, origin: l.hostname, formActionOrigin: l.formSubmitURL, httpRealm: l.httpRealm,
          usernameElement: l.usernameField, passwordElement: l.passwordField,
          timeCreated: l.timeCreated, timeLastUsed: l.timeLastUsed, timePasswordChanged: l.timePasswordChanged, timesUsed: l.timesUsed,
        });
      } catch (error) {
        console.error('Vitre: a login of Firefox could not be read', error);
      }
    }
    return logins;
  }

  // { locked, open }: its logins as they are kept, and what opens a value of them. null when there
  // are none, or none that can be opened.
  async #lockedLogins() {
    if (!(await this.has('logins.json')) || !(await this.has('key4.db'))) return null;
    const { logins = [] } = await IOUtils.readJSON(PathUtils.join(this.#dir, 'logins.json'));
    const locked = logins.filter(l => /^https?:/.test(l.hostname));   // the others are Firefox's, for its account
    if (!locked.length) return null;
    const open = await this.#open('key4.db', async db => {
      const [lock] = await rowsOf(db, "SELECT item1 AS salt FROM metaData WHERE id = 'password'", ['salt']);
      const keys = await rowsOf(db, 'SELECT a102 AS id, a11 AS locked, a100 AS kind FROM nssPrivate', ['id', 'locked', 'kind']);
      return lock ? loginOpener({
        salt: bytesOf(lock.salt),
        keys: keys.filter(({ kind }) => kind && numberIn(kind) === AES_KEY).map(({ id, locked }) => ({ id: bytesOf(id), locked: bytesOf(locked) })),
      }) : null;
    });
    return open && { locked, open };
  }

  // The rows of a query on a copy of one of its stores, as objects.
  #rows(name, query, columns) { return this.#open(name, db => rowsOf(db, query, columns)); }

  // Firefox may have been writing while a copy was made, and then the next one is good.
  async #open(name, use) {
    try { return await this.#openCopy(name, use); } catch { return this.#openCopy(name, use); }
  }

  async #openCopy(name, use) {
    const place = await IOUtils.createUniqueDirectory(PathUtils.profileDir, 'import', 0o700);
    try {
      // The second has what was written lately, while Firefox is open.
      for (const file of [name, `${name}-wal`]) if (await this.has(file)) await IOUtils.copy(PathUtils.join(this.#dir, file), PathUtils.join(place, file));
      const db = await Sqlite.openConnection({ path: PathUtils.join(place, name) });
      try { return await use(db); } finally { await db.close(); }
    } finally {
      await IOUtils.remove(place, { recursive: true });
    }
  }
}

async function rowsOf(db, query, columns) {
  return (await db.execute(query)).map(row => Object.fromEntries(columns.map(c => [c, row.getResultByName(c)])));
}
