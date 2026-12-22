// Firefox's own pages, its settings, its extensions and its error pages, in Vitre's look (issue
// #186): the same text, accent, corners and cards as Vitre's panels, by own-pages.css, without what
// does nothing in Vitre, by own-pages-less.css and settings-less.mjs (issue #243). So are the two
// windows of Firefox's a person still meets, by own-windows.css (issue #219), and what a form opens
// to pick a day or a time, by own-pickers.css (issue #238). Websites and those pages are also told
// which theme is picked, light or dark, as Firefox does for its own themes; a person can still
// choose otherwise under Browser settings, Appearance.
//
// It reads what theme.mjs and glass.css made of the settings from the window itself, so there is
// no second place that knows how a setting turns into a colour.

// By name, and never "about:" as a whole: a website can make an about:blank frame and read the
// styles in it, which would tell it the user's accent.
const PAGES = ['about', 'addons', 'certerror', 'certificate', 'compat', 'config', 'debugging', 'downloads', 'httpsonlyerror', 'keyboard',
  'license', 'logging', 'logins', 'memory', 'neterror', 'networking', 'performance', 'policies', 'preferences', 'processes', 'profiles',
  'protections', 'restartrequired', 'rights', 'serviceworkers', 'sessionrestore', 'settings', 'support', 'tabcrashed', 'telemetry',
  'translations', 'unloads', 'webrtc', 'welcomeback'];
// What the settings open over themselves: theirs, what to clear, addresses and cards, the primary
// password, and certificates.
const DIALOGS = ['chrome://browser/content/preferences/dialogs/', 'chrome://browser/content/sanitize_v2.xhtml',
  'chrome://formautofill/content/', 'chrome://mozapps/content/preferences/', 'chrome://pippki/content/'];
const PRINT = 'chrome://global/content/print.html';
// Page info and the library of bookmarks.
const WINDOWS = ['chrome://browser/content/pageinfo/pageInfo.xhtml', 'chrome://browser/content/places/places.xhtml',
  'chrome://browser/content/setDesktopBackground.xhtml'];
const PICKERS = ['chrome://global/content/datetimepicker.xhtml'];

// The files, and which documents each is for.
const urls = list => list.map(url => `url-prefix("${url}")`);
const OWN_PAGES = [`regexp("about:(${PAGES.join('|')})([?#].*)?")`, ...urls(DIALOGS), `url("${PRINT}")`, ...urls(WINDOWS)];
export const SHEETS = {
  'own-pages.css': OWN_PAGES,
  'own-pages-less.css': OWN_PAGES,
  'own-dialogs.css': urls(DIALOGS),
  'own-keyboard.css': ['regexp("about:keyboard([?#].*)?")'],
  'own-protections.css': ['regexp("about:protections([?#].*)?")'],
  'own-windows.css': urls(WINDOWS),
  'own-pickers.css': urls(PICKERS),
};

const TOKENS = ['--vt-font', '--vt-window', '--vt-bg', '--vt-glass-rgb', '--vt-glass-floor', '--vt-text', '--vt-text-dim',
  '--vt-hover', '--vt-selected', '--vt-raise', '--vt-group', '--vt-separator', '--vt-accent', '--vt-accent-contrast',
  '--vt-accent-text', '--vt-accent-soft', '--vt-radius', '--vt-radius-lg', '--vt-radius-sm', '--vt-radius-pill'];

// For pages, and for what goes by the theme of Firefox's toolbar: the developer tools and the page
// that shows JSON (issue #234).
const THEME_PREFS = ['browser.theme.content-theme', 'browser.theme.toolbar-theme'];
const THEMES = { dark: 0, light: 1 };               // anything else follows the computer
const SYSTEM = 2;
const SETTLE_MS = 120;                              // a slider being dragged is one change

// The sheet for these pages. value(name): what a token is now. css: the text of each file of SHEETS
// by its name. theme: 'light', 'dark' or the computer's. Pages in tabs know it
// already (#tellTheme), the rest is told here.
export function pageSheet(value, css, theme) {
  const tokens = TOKENS.map(name => `${name}: ${value(name)} !important;`).join(' ');
  const root = `:root { color-scheme: ${theme in THEMES ? theme : 'light dark'} !important; ${tokens} }`;
  return [[[...OWN_PAGES, ...urls(PICKERS)], root], ...Object.entries(SHEETS).map(([file, documents]) => [documents, css[file]])]
    .map(([documents, rules]) => `@-moz-document ${documents.join(', ')} {\n${rules}\n}`).join('\n');
}

export class OwnPages {
  #win; #root; #css = null; #timer = null; #observer; #dark; #shared;

  constructor({ win }) {
    this.#win = win;
    this.#root = win.document.documentElement;
    // One for the whole browser: the sheet is, and each window has its own copy of this module.
    this.#shared = win.ChromeUtils.importESModule(new URL('./OwnPagesSheet.sys.mjs', import.meta.url).href).OwnPagesSheet;
    this.#observer = new win.MutationObserver(this.#changed);
    this.#observer.observe(this.#root, { attributes: true, attributeFilter: ['style', 'data-vt-theme', 'data-vt-bg', 'data-vt-transparency'] });
    this.#dark = win.matchMedia('(prefers-color-scheme: dark)');
    this.#dark.addEventListener('change', this.#changed);
    // Firefox sets the prefs for its own theme whenever a window opens or a theme is put in.
    win.addEventListener('windowlwthemeupdate', this.#tellTheme);
    this.#tellTheme();
    const read = async file => [file, await (await win.fetch(new URL(file, import.meta.url))).text()];
    Promise.all(Object.keys(SHEETS).map(read))
      .then(files => { this.#css = Object.fromEntries(files); this.#apply(); })
      .catch(e => console.error('Vitre: the look of Firefox\'s own pages', e));
  }

  #tellTheme = () => {
    const theme = THEMES[this.#root.getAttribute('data-vt-theme')] ?? SYSTEM;
    const { prefs } = this.#win.Services;
    for (const pref of THEME_PREFS) if (prefs.getIntPref(pref, SYSTEM) !== theme) prefs.setIntPref(pref, theme);
    // A theme made for Firefox makes the window itself light or dark, whatever Vitre is set to.
    const { browsingContext } = this.#win;
    if (browsingContext.prefersColorSchemeOverride !== 'none') browsingContext.prefersColorSchemeOverride = 'none';
  };

  #changed = () => {
    this.#tellTheme();
    this.#win.clearTimeout(this.#timer);
    this.#timer = this.#win.setTimeout(() => this.#apply(), SETTLE_MS);
  };

  #apply() {
    if (this.#css === null || !this.#observer) return;
    const style = this.#win.getComputedStyle(this.#root);
    // A photo stays in Vitre's window; a page gets the background Vitre has without one.
    const photo = this.#root.getAttribute('data-vt-bg') === 'photo';
    this.#shared.use(pageSheet(name => style.getPropertyValue(photo && name === '--vt-bg' ? '--vt-bg-vitre' : name).trim(), this.#css,
      this.#root.getAttribute('data-vt-theme')));
  }

  dispose() {
    this.#observer.disconnect();
    this.#observer = null;
    this.#win.clearTimeout(this.#timer);
    this.#dark.removeEventListener('change', this.#changed);
    this.#win.removeEventListener('windowlwthemeupdate', this.#tellTheme);
  }
}
