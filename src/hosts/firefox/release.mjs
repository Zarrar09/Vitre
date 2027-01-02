import { FILES, RELEASES_API } from '../../core/updates.mjs';
import { FirefoxFolderUpdater } from './folder-updater.mjs';
import { FirefoxPackageUpdater } from './package-updater.mjs';
import { FirefoxUpdater } from './updater.mjs';

// This build's version, which engine/prefs/vitre.js has, and the latest Vitre release.
export function firefoxRelease(win, { profiles = null } = {}) {
  const Updater = [FirefoxUpdater, FirefoxPackageUpdater, FirefoxFolderUpdater].find(one => one.supportedBy(win));
  return {
    version: win.Services.prefs.getStringPref('vitre.version', ''),
    file: Updater?.file ?? (win.Services.appinfo.OS === 'Linux' ? FILES.linux : FILES.win),
    update: Updater ? new Updater(win, { profiles }) : null,
    async latest() {
      const res = await win.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store' });
      // GitHub answers a connection that many people share only so many times an hour.
      if (!res.ok) throw new Error(`GitHub answered with ${res.status}`);
      return res.json();
    },
  };
}
