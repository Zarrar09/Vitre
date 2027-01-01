// The profiles of every Firefox on this computer (issue #277): the one that was installed, the
// one from the store, and on Linux those in a box of their own.

import { profilesIn } from '../../core/firefox-profiles.mjs';

const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs');

// A Firefox kept elsewhere, such as a portable one.
const ELSEWHERE = 'vitre.import.firefoxFolder';
const PLACES = {
  Darwin: [['ULibDir', 'Application Support', 'Firefox']],
  WINNT: [['AppData', 'Mozilla', 'Firefox'], ['LocalAppData', 'Packages', 'Mozilla.Firefox_n80bbvh6b1yt2', 'LocalCache', 'Roaming', 'Mozilla', 'Firefox']],
  Linux: [['Home', '.mozilla', 'firefox'], ['Home', '.config', 'mozilla', 'firefox'], ['Home', 'snap', 'firefox', 'common', '.mozilla', 'firefox'], ['Home', '.var', 'app', 'org.mozilla.firefox', '.mozilla', 'firefox']],
};

function folders() {
  const elsewhere = Services.prefs.getStringPref(ELSEWHERE, '');
  if (elsewhere) return [elsewhere];
  return (PLACES[Services.appinfo.OS] ?? []).map(([base, ...rest]) => PathUtils.join(Services.dirsvc.get(base, Ci.nsIFile).path, ...rest));
}

// [{ id, name }], the one Firefox starts with first. id: its folder.
export async function firefoxProfiles() {
  const found = new Map();
  for (const folder of folders()) {
    const list = PathUtils.join(folder, 'profiles.ini');
    if (!(await IOUtils.exists(list))) continue;
    const at = path => PathUtils.joinRelative(folder, Services.appinfo.OS === 'WINNT' ? path.replaceAll('/', '\\') : path);
    for (const { name, path, relative, group } of profilesIn(await IOUtils.readUTF8(list))) {
      found.set(relative ? at(path) : path, name);
      // Those made in Firefox itself are listed in a store of their own, by the names they have there.
      for (const other of group ? await grouped(PathUtils.join(folder, 'Profile Groups', `${group}.sqlite`)) : []) found.set(at(other.path), other.name);
    }
  }
  const used = await Promise.all([...found].map(async ([id, name]) => ((await IOUtils.exists(PathUtils.join(id, 'places.sqlite'))) ? { id, name } : null)));
  return used.filter(Boolean);
}

async function grouped(path) {
  try {
    if (!(await IOUtils.exists(path))) return [];
    const db = await Sqlite.openConnection({ path, readOnly: true });
    try {
      return (await db.execute('SELECT path, name FROM Profiles')).map(row => ({ path: row.getResultByName('path'), name: row.getResultByName('name') }));
    } finally { await db.close(); }
  } catch (error) {
    console.error('Vitre: the list of Firefox profiles could not be read', error);
    return [];
  }
}
