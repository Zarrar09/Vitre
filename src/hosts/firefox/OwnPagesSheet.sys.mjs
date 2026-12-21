// The one stylesheet the browser has for Firefox's own pages (own-pages.mjs), shared by its
// windows. Firefox passes it on to every content process, and open pages take it at once.

const service = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
const { USER_SHEET } = Ci.nsIStyleSheetService;
let current = null;

export const OwnPagesSheet = {
  use(css) {
    const uri = Services.io.newURI(`data:text/css;charset=utf-8,${encodeURIComponent(css)}`);
    if (current?.equals(uri)) return;
    const before = current;
    current = uri;
    // The new one first, so a page is never without.
    service.loadAndRegisterSheet(uri, USER_SHEET);
    if (before) service.unregisterSheet(before, USER_SHEET);
  },
};
