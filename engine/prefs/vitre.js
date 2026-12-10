// Vitre default preferences. Low memory comes first; every pref states its reason.
// Installed as browser/app/profile/vitre.js in the fork build and as a user.js in the dev loader.
// Effects are measured by `npm run bench:memory` (issue #39); keep only what earns its place.

// Content processes ------------------------------------------------------------
// Fewer shared web content processes. Default is 8. Each process carries its own
// JS runtime and caches, so this is the largest single saving. Trade off: one
// heavy page can slow others sharing its process.
pref("dom.ipc.processCount", 4);
// With site isolation each site gets its own process; allow only one per site
// instead of several. Trade off: less parallelism within one busy site.
pref("dom.ipc.processCount.webIsolated", 1);
// Do not keep a spare content process warm for the next tab. Trade off: opening
// a tab to a new site takes a few more milliseconds.
pref("dom.ipc.processPrelaunch.enabled", false);

// Tab unloading -----------------------------------------------------------------
// Let Firefox unload tabs when the OS reports low memory (off by default on Linux).
// Vitre's own policy (src/core/unload.mjs) unloads idle tabs before that point.
pref("browser.tabs.unloadOnLowMemory", true);

// History and caches --------------------------------------------------------------
// Keep at most 2 fully rendered pages for instant back and forward (default up to 8).
// Trade off: going back further reloads from the network or disk cache.
pref("browser.sessionhistory.max_total_viewers", 2);
// Shorter back history per tab (default 50).
pref("browser.sessionhistory.max_entries", 25);
// Remember fewer closed tabs for undo (default 25). Each keeps its session data in memory.
pref("browser.sessionstore.max_tabs_undo", 10);
// Cap the in memory network cache at 32 MB instead of sizing it from total RAM.
pref("browser.cache.memory.capacity", 32768);
// Cap decoded image memory at 512 MB.
pref("image.mem.surfacecache.max_size_kb", 524288);

// Speculative work ----------------------------------------------------------------
// Do not open connections or prefetch pages the user has not asked for. Each one
// costs sockets, buffers and sometimes a whole content process.
pref("network.predictor.enabled", false);
pref("network.prefetch-next", false);
pref("browser.urlbar.speculativeConnect.enabled", false);
pref("browser.places.speculativeConnect.enabled", false);

// Background services ---------------------------------------------------------------
// Nothing runs unless the user asked for it. Also a privacy default.
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("app.shield.optoutstudies.enabled", false);
pref("app.normandy.enabled", false);
pref("browser.crashReports.unsubmittedCheck.autoSubmit2", false);
pref("extensions.pocket.enabled", false);
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry", false);
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);

// Vitre owns the tab UI -----------------------------------------------------------------
// Firefox's own sidebar and vertical tabs would duplicate Vitre's sidebar.
pref("sidebar.revamp", false);
pref("sidebar.verticalTabs", false);
pref("browser.tabs.firefox-view", false);
// Allow userChrome style overrides for users who customise beyond Vitre settings.
pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
