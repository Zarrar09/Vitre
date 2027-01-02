// What the sidebar's address pill shows for a page: the site, without the scheme and a
// leading www, and an icon for how it was reached. The full address is in the one bar.

// As much of a title or an address as anybody reads, for all that shows one. The address of a picture
// opened out of a chat can be the picture, in millions of letters, and with all of them laid out the
// window stands still (issue #453).
const READABLE = 400;
export const brief = text => (text?.length > READABLE ? `${text.slice(0, READABLE)}\u2026` : text);
const ofAPlace = url => /^(https?|file):/i.test(url);

// With Firefox's new tab page turned off (engine/prefs/vitre.js), a new tab shows blanktab.html.
const START_PAGES = /^(about:(newtab|home|blank|privatebrowsing)|chrome:\/\/browser\/content\/blanktab\.html)$/i;

// Pages that are Vitre's home: the window itself with the address bar in the middle
// (issue #55). Private windows get it too, with a line of our own saying what private
// means, in place of Firefox's purple page (issue #104).
const HOME_PAGES = START_PAGES;
export const isHomePage = url => !url || HOME_PAGES.test(url);

// The browser's own pages by the name people know them by (issue #157).
const OWN_PAGES = [
  [/^about:(preferences|settings)/, 'Browser settings'], [/^about:addons/, 'Extensions'], [/^about:downloads/, 'Downloads'],
  [/^about:firefoxview/, 'History'], [/^about:logins/, 'Passwords'], [/^about:config/, 'Advanced settings'],
  [/^about:keyboard/, 'Browser shortcuts'], [/^about:protections/, 'Blocked trackers'], [/^about:translations/, 'Translate'],
  [/^about:(sessionrestore|welcomeback)/, 'Welcome back'], [/^about:processes/, 'Task manager'], [/^about:support/, 'Troubleshooting'], [/^about:(certificate|policies|profiles|performance|memory|about|license|rights|credits|webrtc|networking|unloads|compat|debugging|logging|serviceworkers|telemetry)/, null],
];

// The pages that Vitre itself shows someone around on (src/ui/pages). Their address says nothing to
// anybody.
const TOUR_PAGES = /^chrome:\/\/(browser\/content\/vitre|vitre\/content)\/ui\/pages\//;
export const isTourPage = url => TOUR_PAGES.test(url);

// { title } for a page of the browser's own, with title undefined where the page's own name
// will do, or null for any other page.
export function browserPage(url) {
  const own = OWN_PAGES.find(([page]) => page.test(url));
  return own ? { title: own[1] ?? undefined } : null;
}

// { text, icon: 'lock' | 'globe' | 'search', secure }
export function siteLabel(url) {
  if (!url || START_PAGES.test(url)) return { text: 'Search or enter address', icon: 'search', secure: false };
  const own = browserPage(url);
  if (own?.title) return { text: own.title, icon: 'globe', secure: false };
  if (isTourPage(url)) return { text: 'Part of Vitre', icon: 'globe', secure: false };
  let u;
  const shown = ofAPlace(url) ? url : brief(url);
  try { u = new URL(shown); } catch { return { text: shown, icon: 'globe', secure: false }; }
  if (u.protocol === 'https:' || u.protocol === 'http:') {
    const secure = u.protocol === 'https:';
    return { text: u.host.replace(/^www\./i, ''), icon: secure ? 'lock' : 'globe', secure };
  }
  if (u.protocol === 'file:') return { text: decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? url), icon: 'folder', secure: false };
  // about:, moz-extension: and the like: the page's own name is the clearest.
  return { text: shown.replace(/[?#].*$/, ''), icon: 'globe', secure: false };
}

// Just the site of an address, or nothing for one without a site, as the browser's own pages are.
export function siteOf(url) {
  if (!/^(https?|ftp):/i.test(url ?? '')) return '';
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// The word a site goes by: wikipedia for en.wikipedia.org, bbc for www.bbc.co.uk. A good guess
// without the list of all public suffixes; a number or a single name, such as localhost, is itself.
const SHARED_SUFFIX = /^(ac|co|com|edu|gob|gov|go|ne|net|nhs|or|org)$/;
export function siteName(host) {
  const labels = String(host ?? '').split('.').filter(Boolean);
  if (labels.length < 2 || /^\d+$/.test(labels.at(-1)) || host.includes(':')) return host ?? '';
  const suffix = labels.length > 2 && labels.at(-1).length === 2 && SHARED_SUFFIX.test(labels.at(-2)) ? 2 : 1;
  return labels.at(-1 - suffix);
}

// What a tab at Vitre's home is called.
export const HOME_NAME = 'Home';

// A page's address in a line under its name: the site and path, and words for Vitre's home, whose
// own address means nothing to anybody.
export function shortAddress(url) {
  if (isHomePage(url)) return 'Start page';
  if (browserPage(url) || isTourPage(url)) return 'Vitre';
  if (!/^https?:/i.test(url)) return brief(url);
  try {
    const address = new URL(url);
    return brief(address.hostname.replace(/^www\./, '') + (address.pathname === '/' ? '' : address.pathname));
  } catch { return brief(url); }
}
