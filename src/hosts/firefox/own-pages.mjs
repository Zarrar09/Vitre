// Firefox's own pages, its settings, its extensions and its error pages, in Vitre's look (issue
// #186): the same text, accent, corners and cards as Vitre's panels, by own-pages.css. So are the
// two windows of Firefox's a person still meets, by own-windows.css (issue #219). Websites
// and those pages are also told which theme is picked, light or dark, as Firefox does for its own
// themes; a person can still choose otherwise under Browser settings, Appearance.
//
// It reads what theme.mjs and glass.css made of the settings from the window itself, so there is
// no second place that knows how a setting turns into a colour.

// By name, and never "about:" as a whole: a website can make an about:blank frame and read the
// styles in it, which would tell it the user's accent.
const PAGES = ['about', 'addons', 'certerror', 'certificate', 'config', 'downloads', 'httpsonlyerror', 'license', 'logins',
  'neterror', 'performance', 'policies', 'preferences', 'processes', 'profiles', 'restartrequired', 'rights', 'sessionrestore', 'settings',
  'support', 'tabcrashed', 'unloads', 'welcomeback'];
const DIALOGS = 'chrome://browser/content/preferences/dialogs/';
const PRINT = 'chrome://global/content/print.html';
// Page info and the library of bookmarks.
const WINDOWS = ['chrome://browser/content/pageinfo/pageInfo.xhtml', 'chrome://browser/content/places/places.xhtml'];

const TOKENS = ['--vt-font', '--vt-window', '--vt-bg', '--vt-glass-rgb', '--vt-glass-floor', '--vt-text', '--vt-text-dim',
  '--vt-hover', '--vt-selected', '--vt-raise', '--vt-group', '--vt-separator', '--vt-accent', '--vt-accent-contrast',
  '--vt-accent-text', '--vt-accent-soft', '--vt-radius', '--vt-radius-lg', '--vt-radius-sm', '--vt-radius-pill'];

// For pages, and for what goes by the theme of Firefox's toolbar: the developer tools and the page
// that shows JSON (issue #234).
const THEME_PREFS = ['browser.theme.content-theme', 'browser.theme.toolbar-theme'];
const THEMES = { dark: 0, light: 1 };               // anything else follows the computer
const SYSTEM = 2;
const SETTLE_MS = 120;                              // a slider being dragged is one change

// The sheet for these pages. value(name): what a token is now. css: the text of own-pages.css, and
// of own-windows.css for those two. theme: 'light', 'dark' or the computer's. Pages in tabs know it
// already (#tellTheme), the rest is told here.
export function pageSheet(value, css, theme) {
  const tokens = TOKENS.map(name => `${name}: ${value(name)} !important;`).join(' ');
  const windows = WINDOWS.map(url => `url-prefix("${url}")`).join(', ');
  return `@-moz-document regexp("about:(${PAGES.join('|')})([?#].*)?"), url-prefix("${DIALOGS}"), url("${PRINT}"), ${windows} {
:root { color-scheme: ${theme in THEMES ? theme : 'light dark'} !important; ${tokens} }
${css.pages}
}
@-moz-document ${windows} {
${css.windows}
}`;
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
    // Firefox sets the prefs for its own theme whenever a window opens.
    win.addEventListener('windowlwthemeupdate', this.#tellTheme);
    this.#tellTheme();
    const read = file => win.fetch(new URL(file, import.meta.url)).then(r => r.text());
    Promise.all([read('./own-pages.css'), read('./own-windows.css')])
      .then(([pages, windows]) => { this.#css = { pages, windows }; this.#apply(); })
      .catch(e => console.error('Vitre: the look of Firefox\'s own pages', e));
  }

  #tellTheme = () => {
    const theme = THEMES[this.#root.getAttribute('data-vt-theme')] ?? SYSTEM;
    const { prefs } = this.#win.Services;
    for (const pref of THEME_PREFS) if (prefs.getIntPref(pref, SYSTEM) !== theme) prefs.setIntPref(pref, theme);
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
