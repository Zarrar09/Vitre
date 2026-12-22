// Bringing things over from a Firefox on this computer (issue #277), as one more browser of
// Firefox's import dialog (engine/patches/0012). Its own entry for Firefox stands for the program
// itself, which is Vitre here. What comes along is added to what is there.

import { addressesIn, bookmarkTrees } from '../../core/firefox-bookmarks.mjs';
import { firefoxProfiles } from './firefox-folders.mjs';
import { FirefoxProfile } from './firefox-profile.mjs';

const { MigratorBase } = ChromeUtils.importESModule('resource:///modules/MigratorBase.sys.mjs');
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  FormHistory: 'resource://gre/modules/FormHistory.sys.mjs',
  MigrationUtils: 'resource:///modules/MigrationUtils.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
});

const PAGES_AT_ONCE = 500;   // of the history, so that the window stays quick meanwhile

export class OtherFirefoxMigrator extends MigratorBase {
  static get key() { return 'firefox'; }
  static get displayNameL10nID() { return 'migration-wizard-migrator-display-name-firefox'; }
  static get brandImage() { return new URL('./other-firefox.svg', import.meta.url).href; }

  // null stands for the only one there is. Its name says nothing: nobody chose "default-release".
  async getSourceProfiles() {
    const profiles = await firefoxProfiles();
    return profiles.length === 1 ? null : profiles;
  }

  async getLastUsedDate() {
    const used = await Promise.all((await firefoxProfiles()).map(({ id }) => new FirefoxProfile(id).lastUsed()));
    return new Date(Math.max(0, ...used));
  }

  // What there is to bring from a profile, each with the work of doing so.
  async getResources(chosen) {
    const found = chosen || (await firefoxProfiles())[0];
    if (!found) return [];
    const profile = new FirefoxProfile(found.id), { BOOKMARKS, HISTORY, FORMDATA, PASSWORDS } = lazy.MigrationUtils.resourceTypes;
    return [
      item(BOOKMARKS, () => bringBookmarks(profile)),
      item(HISTORY, () => bringHistory(profile)),
      (await profile.hasOpenLogins()) && item(PASSWORDS, async () => { await lazy.MigrationUtils.insertLoginsWrapper(await profile.logins()); }),
      (await profile.has('formhistory.sqlite')) && item(FORMDATA, () => bringFormEntries(profile)),
    ].filter(Boolean);
  }
}

const item = (type, work) => ({
  type,
  migrate(done) { work().then(() => done(true), error => { console.error(error); done(false); }); },
});

// What a query of one column finds in Vitre's own bookmarks and history.
async function own(query) {
  const db = await lazy.PlacesUtils.promiseDBConnection();
  return new Set((await db.execute(query)).map(row => row.getResultByIndex(0)));
}

async function bringBookmarks(profile) {
  const { MigrationUtils } = lazy;
  const known = await own('SELECT DISTINCT p.url FROM moz_bookmarks b JOIN moz_places p ON p.id = b.fk');
  const trees = bookmarkTrees(await profile.bookmarks(), known);
  for (const { guid, children } of trees) await MigrationUtils.insertManyBookmarksWrapper(children, guid);
  // The pages have to be there before their icons, and nobody has to wait for these.
  profile.icons(addressesIn(trees)).then(icons => MigrationUtils.insertManyFavicons(icons)).catch(console.error);
}

async function bringHistory(profile) {
  const { MigrationUtils } = lazy, since = Date.now() - MigrationUtils.HISTORY_MAX_AGE_IN_MILLISECONDS;
  const known = await own(`SELECT (v.visit_date / 1000) || ' ' || p.url FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id WHERE v.visit_date > ${since * 1000}`);
  const pages = (await profile.pages(since)).map(page => ({ ...page, visits: page.visits.filter(v => !known.has(`${v.date.getTime()} ${page.url}`)) })).filter(page => page.visits.length);
  for (let at = 0; at < pages.length; at += PAGES_AT_ONCE) await MigrationUtils.insertVisitsWrapper(pages.slice(at, at + PAGES_AT_ONCE));
}

async function bringFormEntries(profile) {
  const entries = (await profile.formEntries()).filter(e => e.fieldname && e.value);
  const known = new Set((await lazy.FormHistory.search(['fieldname', 'value'], {})).map(e => JSON.stringify([e.fieldname, e.value])));
  await lazy.FormHistory.update(entries.filter(e => !known.has(JSON.stringify([e.fieldname, e.value]))).map(entry => ({ op: 'add', ...entry })));
}
