// Vitre dev loader. Firefox skips the first line of this file.
// Installed into the Firefox install folder by `npm run firefox:dev`.
//
// It does nothing unless the profile has chrome/vitre/chrome.manifest, so other
// profiles using the same Firefox stay stock. The manifest maps chrome://vitre/ to the
// copy of the UI in the profile, and every new browser window gets the Vitre boot module.
try {
  (function () {
    const dirs = Cc["@mozilla.org/file/directory_service;1"].getService(Ci.nsIProperties);
    const manifest = dirs.get("UChrm", Ci.nsIFile);
    manifest.append("vitre");
    manifest.append("chrome.manifest");
    if (!manifest.exists()) return;
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).autoRegister(manifest);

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
    Cc["@mozilla.org/observer-service;1"].getService(Ci.nsIObserverService)
      .addObserver(observer, "browser-delayed-startup-finished");
  })();
} catch (e) {
  // Report to the browser console; which reporter exists depends on the Firefox version.
  try { console.error("Vitre dev loader:", e); } catch (_) { Components.utils.reportError(e); }
}
