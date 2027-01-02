// Firefox host: the host contract (src/core/host.mjs) on top of gBrowser and Services.prefs.
// Runs inside a browser window (chrome://browser/content/browser.xhtml). Each concern has a
// file of its own; this is the one front the rest of Vitre sees.

import { MemoryDocuments } from '../../core/host.mjs';
import { FirefoxBookmarks } from './bookmarks.mjs';
import { FirefoxClosedTabs } from './closed-tabs.mjs';
import { FirefoxContainers } from './containers.mjs';
import { FirefoxCursors } from './cursors.mjs';
import { FirefoxDocuments } from './documents.mjs';
import { FirefoxDownloads } from './downloads.mjs';
import { FirefoxDroppedLinks } from './dropped-links.mjs';
import { FirefoxExtensionAsks } from './extension-asks.mjs';
import { FirefoxExtensions } from './extensions.mjs';
import { FallenTabs } from './fallen-tabs.mjs';
import { FirefoxFiles } from './files.mjs';
import { FirefoxHistory } from './history.mjs';
import { LOGO, LOGO_SYMBOL, logoOf } from './icons.mjs';
import { FirefoxNav } from './nav.mjs';
import { FirefoxAlerts } from './alerts.mjs';
import { firefoxNotify } from './notify.mjs';
import { FirefoxPicks } from './picks.mjs';
import { FirefoxProcesses } from './processes.mjs';
import { requestPointer } from './pointer.mjs';
import { FirefoxPrefs } from './prefs.mjs';
import { FirefoxProfiles } from './profiles.mjs';
import { firefoxRelease } from './release.mjs';
import { FirefoxSpaces } from './spaces.mjs';
import { missingSandbox } from './sandbox.mjs';
import { FirefoxStartup } from './startup.mjs';
import { FirefoxTabs } from './tabs.mjs';
import { FirefoxTiles } from './tiles.mjs';
import { FirefoxWindow } from './window.mjs';
import { FirefoxScreenshots } from './screenshots.mjs';
import { VideoWindow } from './video-window.mjs';
import { FirefoxZoom } from './zoom.mjs';

export function createFirefoxHost(win) {
  const os = win.Services.appinfo.OS;
  const prefs = new FirefoxPrefs(win.Services);
  const spaces = new FirefoxSpaces(win);
  const containers = FirefoxContainers.supportedBy(win) ? new FirefoxContainers(win) : undefined;
  const tabs = new FirefoxTabs(win, { tiles: new FirefoxTiles(win), spaces, picks: new FirefoxPicks(win), containers, video: new VideoWindow(win) });
  const nav = new FirefoxNav(win);
  const zoom = new FirefoxZoom(win, { usual: () => win.ZoomUI.getGlobalValue() });
  const isPrivate = win.PrivateBrowsingUtils.isWindowPrivate(win);
  const alerts = new FirefoxAlerts(win);
  const closedTabs = win.SessionStore ? new FirefoxClosedTabs(win, { isPrivate }) : undefined;
  const fallenTabs = win.SessionStore ? new FallenTabs(win) : undefined;
  const extensionAsks = new FirefoxExtensionAsks(win);
  const profiles = FirefoxProfiles.supportedBy(win) ? new FirefoxProfiles(win) : undefined;
  let downloads, screenshots;
  try {
    downloads = new FirefoxDownloads(win.ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs').Downloads, { win, isPrivate });
  } catch { /* no download list here */ }
  try {
    screenshots = new FirefoxScreenshots(win);
  } catch { /* nor its tool for screenshots */ }
  return {
    tabs,
    droppedLinks: new FirefoxDroppedLinks(win, tabs),
    spaces,
    containers,
    nav,
    zoom,
    bookmarks: win.PlacesUtils ? new FirefoxBookmarks(win.PlacesUtils, tabs,
      () => win.ChromeUtils.importESModule('resource://gre/modules/PlacesTransactions.sys.mjs').PlacesTransactions) : undefined,
    history: win.PlacesUtils ? new FirefoxHistory(win.PlacesUtils, win.Ci, { isPrivate }) : undefined,
    copy: text => win.Cc['@mozilla.org/widget/clipboardhelper;1'].getService(win.Ci.nsIClipboardHelper).copyString(text),
    isPrivate,
    // What a private window writes down goes with it, unless it is part of how Vitre is set up.
    documents: (folder, { ofSettings = false } = {}) => (isPrivate && !ofSettings ? new MemoryDocuments() : new FirefoxDocuments(win, folder)),
    prefs,
    logo: logoOf(128),
    symbols: new Map([[LOGO, LOGO_SYMBOL]]),
    release: firefoxRelease(win, { profiles }),
    // The pref and bookmark observers live in services that outlive the window. Left in
    // place they would keep a closed window, and all of Vitre in it, in memory.
    dispose() {
      tabs.dispose();
      spaces.dispose();
      containers?.dispose();
      nav.dispose();
      zoom.dispose();
      prefs.dispose();
      this.bookmarks?.dispose();
      downloads?.dispose();
      closedTabs?.dispose();
      fallenTabs?.dispose();
      alerts.dispose();
      extensionAsks.dispose();
      profiles?.dispose();
      screenshots?.dispose();
    },
    downloads,
    screenshots,
    closedTabs,
    alerts,
    profiles,
    extensions: new FirefoxExtensions(win),
    extensionAsks,
    files: new FirefoxFiles(win),
    cursors: FirefoxCursors.supportedBy(win) ? new FirefoxCursors(win) : undefined,
    now: () => Date.now(),
    memory: win.Services.sysinfo.getProperty('memsize') / 2 ** 30,
    processes: new FirefoxProcesses(win),
    platform: os === 'Darwin' ? 'mac' : os === 'WINNT' ? 'win' : 'linux',
    pointer: () => requestPointer(win),
    notify: note => firefoxNotify(win, alerts, note),
    window: new FirefoxWindow(win),
    startup: FirefoxStartup.of(win, prefs),
    missingSandbox: missingSandbox(win),
  };
}
