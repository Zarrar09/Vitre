// Vitre dev loader. Firefox skips the first line of this file.
// Installed into the Firefox install folder by `npm run firefox:dev`.
//
// It does nothing unless the profile has chrome/vitre/chrome.manifest, so other
// profiles using the same Firefox stay stock. The manifest maps chrome://vitre/
// to the working tree, and every new browser window gets the Vitre boot module.
try {
  (function () {
    const { interfaces: Ci, manager: Cm } = Components;
    const manifest = Services.dirsvc.get("UChrm", Ci.nsIFile);
    manifest.append("vitre");
    manifest.append("chrome.manifest");
    if (!manifest.exists()) return;
    Cm.QueryInterface(Ci.nsIComponentRegistrar).autoRegister(manifest);

    const BOOT = "chrome://vitre/content/hosts/firefox/boot.mjs";
    const observer = {
      observe(win) {
        if (win.location.href !== "chrome://browser/content/browser.xhtml") return;
        const doc = win.document;
        const script = doc.createElementNS("http://www.w3.org/1999/xhtml", "script");
        script.type = "module";
        script.src = BOOT;
        doc.documentElement.append(script);
      },
    };
    Services.obs.addObserver(observer, "browser-delayed-startup-finished");
  })();
} catch (e) {
  Components.utils.reportError(e);
}
