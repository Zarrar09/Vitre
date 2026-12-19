// What the sidebar's address pill shows for a page: the site, without the scheme and a
// leading www, and an icon for how it was reached. The full address is in the one bar.

// With Firefox's new tab page turned off (engine/prefs/vitre.js), a new tab shows blanktab.html.
const START_PAGES = /^(about:(newtab|home|blank|privatebrowsing)|chrome:\/\/browser\/content\/blanktab\.html)$/i;

// Pages that are Vitre's home: the window itself with the address bar in the middle
// (issue #55). Private windows get it too, with a line of our own saying what private
// means, in place of Firefox's purple page (issue #104).
const HOME_PAGES = START_PAGES;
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

// A page's address in a line under its name: the site and path, and no address at all for
// Vitre's home, whose own one means nothing to anybody.
export function shortAddress(url) {
  if (isHomePage(url)) return 'Home';
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return url;
    return u.hostname.replace(/^www\./, '') + (u.pathname === '/' ? '' : u.pathname);
  } catch { return url; }
}
