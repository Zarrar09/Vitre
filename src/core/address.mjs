// What the sidebar's address pill shows for a page: the site, without the scheme and a
// leading www, and an icon for how it was reached. The full address is in the one bar.

const START_PAGES = /^about:(newtab|home|blank|privatebrowsing)$/i;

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
