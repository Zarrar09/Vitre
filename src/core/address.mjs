// What the sidebar's address pill shows for a page: the site, without the scheme and a
// leading www, and an icon for how it was reached. The full address is in the one bar.

// With Firefox's new tab page turned off (engine/prefs/vitre.js), a new tab shows blanktab.html.
const START_PAGES = /^(about:(newtab|home|blank|privatebrowsing)|chrome:\/\/browser\/content\/blanktab\.html)$/i;

// Pages that are Vitre's home: the window itself with the address bar in the middle
// (issue #55). Private windows keep Firefox's page, which explains what private means.
const HOME_PAGES = /^(about:(newtab|home|blank)|chrome:\/\/browser\/content\/blanktab\.html)$/i;
export const isHomePage = url => !url || HOME_PAGES.test(url);

// { text, icon: 'lock' | 'globe' | 'search', secure }
export function siteLabel(url) {
  if (!url || START_PAGES.test(url)) return { text: 'Search or enter address', icon: 'search', secure: false };
  let u;
  try { u = new URL(url); } catch { return { text: url, icon: 'globe', secure: false }; }
  if (u.protocol === 'https:' || u.protocol === 'http:') {
    const secure = u.protocol === 'https:';
    return { text: u.host.replace(/^www\./i, ''), icon: secure ? 'lock' : 'globe', secure };
  }
  if (u.protocol === 'file:') return { text: decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? url), icon: 'folder', secure: false };
  // about:, moz-extension: and the like: the page's own name is the clearest.
  return { text: url.replace(/[?#].*$/, ''), icon: 'globe', secure: false };
}
