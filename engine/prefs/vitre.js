// Vitre default preferences. Low memory matters, but never at the cost of security or speed;
// every pref states its reason.
// Installed as browser/app/profile/vitre.js in the fork build and as a user.js in the dev loader.
// Effects are measured by `npm run bench:memory` and written down in docs/memory.md (issues #39
// and #62); keep only what earns its place.

// Content processes ------------------------------------------------------------
// None. Vitre keeps Firefox's process defaults and full site isolation. Measured in #62:
// dom.ipc.processCount only counts shared web processes, which site isolation does not use;
// dom.ipc.processCount.webIsolated 1 saved a few MB a tab at the cost of tabs of one site
// slowing each other; and turning off dom.ipc.processPrelaunch.enabled saved the spare
// processes (about 26 MB) but made every tab to a new site about 30 ms slower.
// Vitre saves memory by unloading tabs the user is not using (src/core/unload.mjs).

// Tab unloading -----------------------------------------------------------------
// Let Firefox unload tabs when the OS reports low memory (off by default on Linux).
// Vitre's own policy (src/core/unload.mjs) unloads idle tabs before that point.
pref("browser.tabs.unloadOnLowMemory", true);
// How long a tab still counts as playing once it is quiet, which the engine takes two seconds to
// be sure of (default 3000).
pref("browser.tabs.delayHidingAudioPlayingIconMS", 700);

// History and caches --------------------------------------------------------------
// Firefox's own sizes stay for the pages kept for instant back and forward
// (browser.sessionhistory.max_total_viewers; fewer means going back reloads the page) and
// for the memory cache (browser.cache.memory.capacity; Firefox already caps it at 32 MB).
// Shorter back history per tab (default 50). Each entry is kept in the session data.
pref("browser.sessionhistory.max_entries", 25);
// Remember fewer closed tabs for undo (default 25). Each keeps its session data in memory.
pref("browser.sessionstore.max_tabs_undo", 10);

// The first moment of a start (issue #371) ------------------------------------------
// Do not draw a picture of Firefox's toolbar before there is a window. What comes first is Vitre's
// background (src/hosts/firefox/curtain).
pref("browser.startup.preXulSkeletonUI", false);

// After a crash -------------------------------------------------------------------
// Always ask what to bring back (default 1: the first time everything opens again without a word).
// A page that brings Vitre down would do it again, and Enter is enough to have it all back.
pref("browser.sessionstore.max_resumed_crashes", 0);
// Cap decoded image memory at 512 MB (default 2 GB or a quarter of RAM, whichever is less).
// Only reached on image heavy pages; images past the cap are decoded again when shown.
pref("image.mem.surfacecache.max_size_kb", 524288);

// While the display is off ------------------------------------------------------------
// Windows that nobody can see count as hidden, as they do while the computer is locked (default
// false). Without it the page in front keeps drawing, and on some graphics cards every picture of a
// page that moves stays in the card's memory, hundreds of megabytes a second (issue #464). Sound plays on.
pref("widget.windows.window_occlusion_tracking_display_state.enabled", true);

// Speculative work ----------------------------------------------------------------
// Do not open connections or prefetch pages the user has not asked for. A privacy
// default: the saving in memory is a few sockets and buffers. Trade off: a page opened
// from the address bar or a bookmark waits for its connection to be set up.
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

// Firefox's own prompts ----------------------------------------------------------------
// Nothing asks for attention by itself (issue #207). On its second start Firefox asked to be the
// default browser, and said that the last tabs can be restored from a menu Vitre does not have.
// Vitre offers both where they are looked for: in its welcome, its settings and its menu.
// Locked, since Firefox turns its question on again as soon as Vitre was asked to become the default.
pref("browser.shell.checkDefaultBrowser", false, locked);
// The way of Mozilla's helper to become it without the user, which is not built, and its own hint.
pref("browser.shell.setDefaultBrowserUserChoice", false);
pref("browser.shell.setDefaultGuidanceNotifications", false);
pref("browser.startup.couldRestoreSession.count", -1);
// Its bar about a Linux that holds back part of the sandbox, which says Firefox and leads to how to mend
// it there. Vitre says it itself (src/ui/sandbox-notice.mjs).
pref("security.sandbox.warn_unprivileged_namespaces", false);
// Mozilla's terms of use for Firefox, which an official build puts in front of the first page.
// Mozilla's packages for Linux turn the first of these on again while they run.
pref("browser.preonboarding.enabled", false);
pref("termsofuse.bypassNotification", true);
// None of Firefox's tips, promotions and callouts, which it asks Mozilla for every hour. A source
// that is null is no source.
pref("browser.newtabpage.activity-stream.asrouter.providers.onboarding", "null");
pref("browser.newtabpage.activity-stream.asrouter.providers.cfr", "null");
pref("browser.newtabpage.activity-stream.asrouter.providers.message-groups", "null");
pref("browser.newtabpage.activity-stream.asrouter.providers.messaging-experiments", "null");
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
// Nor changes to how the browser works that Mozilla rolls out to Firefox from afar.
pref("nimbus.rollouts.enabled", false);
// Nor add-ons of Mozilla's own that it can put into a Firefox out there, unasked and unlisted.
pref("extensions.systemAddon.update.enabled", false);

// Vitre owns the tab UI -----------------------------------------------------------------
// Home is the window itself with the address bar in the middle (issue #55), so Firefox's
// new tab page is never loaded or kept preloaded: no network requests, no content process
// held for it, and a new tab opens at once.
pref("browser.newtabpage.enabled", false);
// No separate "Vitre Private Browsing" shortcut in the Start menu, and private windows share
// Vitre's taskbar icon. Firefox made that shortcut on first run, and it was the only Vitre
// entry in the Start menu, so it got pinned and every window opened private (issue #104).
pref("browser.privateWindowSeparation.enabled", false);
pref("browser.newtab.preload", false);
pref("browser.startup.homepage", "about:blank");
// Firefox's own sidebar and vertical tabs would duplicate Vitre's sidebar, and leave an empty column
// beside it. Locked, so that neither a synced nor an imported profile turns them on (issue #243).
pref("sidebar.revamp", false, locked);
pref("sidebar.verticalTabs", false, locked);
pref("browser.tabs.firefox-view", false);
// Nor names for the groups of its tab bar, from a language model it would download (issue #243).
pref("browser.tabs.groups.smart.enabled", false);
// Allow userChrome style overrides for users who customise beyond Vitre settings.
pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
// Which Vitre this is, whatever Firefox it is built on. Each release counts up by one: 1.09, 1.10, 1.11.
// The release notice compares it to the latest release, and the release gets its name from it.
pref("vitre.version", "1.09");
// Where a note goes that Vitre crashed (src/core/crash-note.mjs). It is sent when somebody presses for it,
// never by itself. Empty: no such button.
pref("vitre.crashNotes", "https://vitrebrowser.com/api/crash");

// Menus and panels ------------------------------------------------------------------
// Vitre draws its own glass on them (popups.css). Windows' own backdrop would lie under it.
pref("widget.windows.mica.popups", 0);
// The colours a site gives its own list are kept on every system. Linux and macOS leave them out,
// for lists that the system draws; Vitre draws them all.
pref("dom.forms.select.customstyling", true);
// No chatbot in the right click menu, on chosen words or in the sidebar. Nothing is lost:
// Firefox only passes the words on to a website the user signs in to.
pref("browser.ml.chat.enabled", false);
pref("browser.ml.chat.menu", false);
// Nor link previews, which download a language model to sum a page up.
pref("browser.ml.linkPreview.enabled", false);

// Firefox's own pages ----------------------------------------------------------------
// Its settings, extensions and error pages stay, in Vitre's look (own-pages.css, issue #186).
// No drawings of Firefox's mascot on error pages, and no note about how Firefox's settings changed.
pref("browser.netError.illustration.enabled", false);
pref("browser.settings-redesign.promo.dismissed", true);
// Nor a page that offers Mozilla's other products as if they were Vitre's.
pref("browser.preferences.moreFromMozilla", false);
// Nor offers of its mail service in email fields (issue #214).
pref("signon.firefoxRelay.feature", "disabled");
// Nor on the page that counts blocked trackers (issue #250): a "Vitre for phones", which are Firefox's
// apps, the password service, which has a page of its own here, and in some countries a VPN.
pref("browser.contentblocking.report.show_mobile_app", false);
pref("browser.contentblocking.report.lockwise.enabled", false);
pref("browser.contentblocking.report.hide_vpn_banner", true);
pref("browser.vpn_promo.enabled", false);
// The extensions page has the user's extensions, without suggestions fetched from Mozilla each time.
pref("extensions.getAddons.showPane", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);

// Bookmarks ------------------------------------------------------------------------
// One press of the star saves the page at once (issue #117). Pressing it again opens the editor, which Firefox shows first instead. Firefox's own note that a page
// was saved hangs on toolbar buttons Vitre hides; a count of 3 is how it knows to stop.
pref("browser.bookmarks.editDialog.showForNewBookmarks", false);
pref("browser.bookmarks.editDialog.confirmationHintShowCount", 3);

// Address bar -----------------------------------------------------------------------
// The bar sits in the middle of the window at home, so its suggestions have half of it.
pref("browser.urlbar.maxRichResults", 8);
// No adverts in it (issue #214). Firefox switches its Suggest service on, sponsored results
// included, once it knows that the user is in one of some countries, and sets a list of sites to
// begin with the same way. What is locked stays as it is here.
pref("browser.urlbar.quicksuggest.enabled", false, locked);
pref("browser.urlbar.suggest.quicksuggest.all", false, locked);
pref("browser.urlbar.suggest.quicksuggest.sponsored", false, locked);
// Empty, it has the sites the user visits most: not what is searched for in the country, which
// would be asked for each time, nor sites chosen by Mozilla.
pref("browser.urlbar.trending.featureGate", false);
pref("browser.topsites.contile.enabled", false);
pref("browser.topsites.useRemoteSetting", false);
pref("browser.newtabpage.activity-stream.default.sites", "", locked);
// And no headings between the results. One of them is "Firefox Suggest".
pref("browser.urlbar.groupLabels.enabled", false);

// Alt begins most of Vitre's shortcuts, so pressing it alone does not bring Firefox's menu bar in
// over the page (issue #201). F10 does.
pref("ui.key.menuAccessKeyFocuses", false);

// After F11 the address bar and the window buttons come in at the top edge as they do in a window
// (issue #87). Firefox would slide its whole toolbar away, and the buttons with it.
pref("browser.fullscreen.autohide", false);

// The notch shows downloads (issue #156), so Firefox's own panel does not open over the page.
pref("browser.download.alwaysOpenPanel", false);
