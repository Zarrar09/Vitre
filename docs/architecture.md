# Vitre architecture

Vitre is a Firefox ESR browser whose window has no tab bar. Tabs live in a glass sidebar on the left and in a launcher that opens around the cursor. This document explains how the code is layered so that the interface can be built and tested long before a full Firefox build exists.

## Layers

```
+--------------------------------------------------------------+
|  UI core           src/core  src/ui                          |
|  plain ES modules and CSS, no Firefox APIs                   |
+------------------------------+-------------------------------+
|  Host adapters               |                               |
|  harness/mock-host.mjs       |  src/hosts/firefox            |
|  (dev harness, tests)        |  (browser chrome)             |
+------------------------------+-------------------------------+
|  Engine layer      engine/                                   |
|  ESR pin, prefs, mozconfigs, branding, patches, dev loader   |
+--------------------------------------------------------------+
```

### 1. UI core

`src/core` holds logic with no DOM or browser dependency: the tab model, the settings store, hotkey parsing, spring physics, launcher layout math, fuzzy matching and the tab unload policy. All of it is covered by unit tests that run under plain Node.

`src/ui` holds the surfaces: the sidebar and its notch, the launcher, and the settings page, plus `glass.css` with the design tokens. UI modules receive a host and a root element and never reach for globals such as `gBrowser`.

`src/vitre.mjs` is the single entry point. It takes a host, mounts the surfaces and wires hotkeys. The harness and Firefox both call it.

### 2. Host adapters

A host is a small object that implements the contract in `src/core/host.mjs`:

| Part | Purpose |
| --- | --- |
| `tabs` | list, open, close, activate, move, pin, discard, and change events |
| `prefs` | get, set and observe values under the `vitre.` prefix |
| `now()` | clock used by the memory policy, replaceable in tests |
| `release` | optional: this build's version and the latest Vitre release, for the release notice |
| `alerts` | optional: what sites have to say: the list for this window, open, close, hold, quiet for a while, and change events |
| `bookmarks` | optional: the browser's bookmarks, one folder at a time, insert, rename, move, remove with undo, search, open in a tab, and change events |
| `history` | optional: search visited pages, best first; read them by day, a part at a time, and remove them |
| `spaces` | optional: separate sets of tabs: list, switch, add, rename, remove |
| `containers` | optional: tabs with cookies of their own: the list, and where they are managed |

`harness/mock-host.mjs` keeps tabs in memory and prefs in `localStorage`. `src/hosts/firefox/host.mjs` maps the same contract onto Firefox: it only puts the parts together, and each part of the contract is a file beside it (`tabs.mjs`, `bookmarks.mjs`, `downloads.mjs` and so on). `boot.mjs` starts it all in a window: it makes the host, mounts the interface, and gives what is left of Firefox's own window (its menus, find bar, dialogs and address bar) to small classes that fit it in.

A window is on the screen before Vitre is in it, so `src/hosts/firefox/curtain` hides what is there until then (issue #371): `load.js` is a script in the head of `browser.xhtml` that is not deferred, and `boot.mjs` beside it draws the background from the settings over the window, and takes it away once `start()` in the host's own `boot.mjs` says that Vitre and the start page are there. If they do not come, it goes by itself after five seconds. The empty window that Firefox opens first of all at a start gets the same (`engine/patches/0022-first-window.patch`). What is behind it can be typed into, so it is clear and not hidden.

A split window is made of small parts: `src/core/tiles.mjs` has the rules (which tile goes where, what moving one does), `src/hosts/firefox/tiles.mjs` applies them on top of Firefox's split view, `tile-focus.mjs` makes the tile under the pointer the active one, `tile-bar.mjs` puts the address bar over it, and `src/ui/split-picker.mjs` asks which tab goes in.

A right click where nothing else is opens the window's own menu (`src/ui/window-menu.mjs`). Whatever moves the window has to have one, by preventing the event's default: Windows takes such a place for its title bar and opens the menu of Restore, Move and Close there.

Picking several tabs is split the same way: `src/hosts/firefox/picks.mjs` puts Firefox's own picking behind the host's `pick`, `pickTo`, `pickNone` and `closePicked`, `src/ui/tab-picks.mjs` has the keys, `picked-menu.mjs` what can be done to all of them, and `tab-drag.mjs` moves one row or many. A place a tab can be dragged to gets all of them as the third argument of `take`.

Spaces, the separate sets of tabs, are made the same way: `src/core/spaces.mjs` has the list and what can be done with it, `src/core/swipe.mjs` reads a touchpad swipe out of wheel events, `src/hosts/firefox/spaces.mjs` hides the tabs of the spaces that are not on screen and saves all of it with the session, and `src/ui/space-switcher.mjs` is the row in the sidebar. `TabModel.list()` has the tabs of the space on screen, and `all()` those of every space.

What sites have to say goes the same way: `src/core/alerts.mjs` has the rules (how long one stays, and which makes way), `src/hosts/firefox/AlertsService.sys.mjs` stands once for the whole browser where Firefox looks for the system's service for messages, and decides whether one is Vitre's to show and where, `alerts.mjs` beside it is what one window sees of that, and `src/ui/alert-list.mjs` draws them. The list is used twice: by `src/ui/notch-alerts.mjs` out of the notch, and by `src/hosts/firefox/alert-window`, a small window of its own for the corner of the screen, which has a `boot.mjs` as a browser window does. What every window of Vitre's own needs, the styles, the settings, the motion and the look, is put on it by `dress()` in `src/dress.mjs`.

Pages of Vitre's can stand in for Firefox's own: `engine/page-overrides.json` has Firefox's address and the file here, and both the import and the profile for trying things out make chrome manifest lines of it. There are three (issues #333 and #285). `src/hosts/firefox/comeback` is the page after a crash: `src/core/comeback.mjs` reads the saved session and leaves out what is not wanted, `src/ui/comeback.mjs` is the list, and the game above it is `src/core/notch-run.mjs` (the rules, without a clock or a picture, so they can be tested) and `src/ui/notch-run.mjs` (the strip that draws them). `src/hosts/firefox/tab-fell` is what a tab shows whose page crashed. It is as powerless as a website, and asks for what it needs by the functions Firefox gives to that address. `src/hosts/firefox/profile-chooser` is the window that asks for a profile, which Firefox opens before there is a browser, so it has a `boot.mjs` of its own.

Profiles are Firefox's: `src/hosts/firefox/profiles.mjs` puts its list of them, its folders and its way to start one behind the host's `profiles`. What Vitre adds is a look, which is a light, a pet and a picture. `src/core/profiles.mjs` has what can be said about one without a browser, `src/ui/profile-pane.mjs` draws it, and that pane is the same in the window that asks (`profile-chooser.mjs`), behind the picture in the sidebar (`profile-panel.mjs`) and where one is made or changed (`profile-editor.mjs`). `src/ui/own-profile.mjs` keeps the profile in use in step with the settings for the pet and the picture.

The pet on the notch is in four parts: `src/core/pet.mjs` decides what it does next, `src/core/pet-growth.mjs` what it has learned, `src/ui/pet-body.mjs` draws and moves it, and `src/ui/pet.mjs` is its life on the notch. The tricks are data, in `src/ui/pet-tricks.mjs`: a new one is a few lists of keyframes there and a name in `pet-growth.mjs`.

A new Vitre comes from GitHub's releases. `src/core/updates.mjs` finds out about it and trusts only a file in its own place with a checksum. `src/core/update-run.mjs` says how far it is, from the offer to the restart, and the notice (`update-notice.mjs`) and the row in the settings (`update-row.mjs`) both show that. `src/hosts/firefox/updater.mjs` does the work where the installer put Vitre: it downloads the installer, checks it, and starts it with `/update=<folder>` as Vitre closes. From there on it is the installer's window (`engine/installer`), which waits for Vitre to be gone, copies, and opens it again.

The optional top bar is made only while it is on: `src/core/top-bar.mjs` has what can be on it and in which order, `src/ui/top-bar-items.mjs` makes each item (a new one is a name in the first and a function in the second), `src/ui/top-bar.mjs` puts them together, `src/ui/edge-reveal.mjs` brings the bar in from the top edge, and `src/ui/top-bar-chips.mjs` is its row in the settings. The host only makes room for it, by the attributes the bar sets.

### 3. Engine layer

`engine/firefox.json` pins the Firefox ESR version. Two paths load Vitre into Firefox:

- **Dev loader** (`engine/dev`, `npm run firefox:dev`). An autoconfig bootstrap registers `chrome://vitre/` against a copy of `src/` in the profile's chrome folder and loads `src/hosts/firefox/load.js` into every browser window of a stock Firefox ESR install. The copy is there because the pointer actor also runs in sandboxed content processes, which cannot read the working tree. No compile step: rerunning the command refreshes the copy.
- **Fork build** (`npm run engine:fetch`, `npm run engine:import`, then `mach build`). The UI is copied into `browser/base/content/vitre`, registered in `jar.mn`, and `browser.xhtml` is patched to load the same `load.js`, and the curtain before it. This is the release path.

## How the code is written

Vitre has no framework, so a few plain habits do that work. `test/structure.test.mjs` checks the first two.

**Layers only look down.** `src/core` uses only itself, `src/ui` uses `core`, and a host uses `core` and the contract. When something in a host needs a thing from the interface, `boot.mjs` hands it over.

**A file has one job**, says in its first lines what that is, and imports only what it uses.

**Whatever changes says so (observer).** A source holds an `Emitter` (`src/core/emitter.mjs`) made with the names of its events, `new Emitter('change', 'list')`. `on()` returns the function that stops listening, and whoever listens calls it in `dispose()`. A name the source does not have throws at once. `Settings` has an event for each setting. Nothing polls.

**Looks are objects, not branches (strategy).** Where one thing can show in several ways, each way is an object or class with the same few members, picked by name from a map:

| To add | Write | And name it in |
| --- | --- | --- |
| a state of the notch | an object in `src/ui/island-states.mjs` | the rules in `src/core/island-state.mjs` |
| a launcher look | a class with the members of `PanelLook` in `src/ui/launcher-list.mjs` | the map in `src/ui/launcher.mjs`, the setting in `src/core/schema.mjs` |
| a widget for the notch | its card in `src/ui/notch-tools.mjs` | `WIDGETS` in `src/core/notch-tools.mjs`, a setting `notch.<name>` |
| a card of the notch about a tab | a function like `src/ui/notch-media.mjs`, from the parts of `notch-tab-parts.mjs` | `TAB_CARDS` in `src/ui/notch-tools.mjs`; what opens it has that name as its `data-act` |
| a setting | an entry in `src/core/schema.mjs` | a group of `PAGES` in the same file; the settings page draws it by its type |
| a kind of control for one | a function in `src/ui/setting-controls.mjs` | `CONTROLS` there, by the setting's type |
| a chapter of the tour on the first start | a function in a file of `src/ui/tour` that gives it, with its tasks: where each thing is, how to see that it was done, how to do it for someone, and what is said about it | the list in `src/ui/tour/chapters.mjs`, which says what a task can have |
| a sound of the tour | a method of `TourTones` in `src/ui/tour/tones.mjs`, which plays the notes of `src/core/tour-tune.mjs`. Nothing is heard before the first press | the task or the part that sounds |
| a move that its drawn pointer shows | an object of `GESTURES` in `src/core/tour-gestures.mjs`: where the pointer is after each part of it | the `gesture` of a task |
| a page for the tour to show things on | a page in `src/ui/pages`, shown by `TourPages` | the `page` of a chapter |
| a page in place of one of Firefox's | a folder in `src/hosts/firefox` with an `index.html` that names what it loads in full, `chrome://vitre/content/...` | `engine/page-overrides.json` |
| a page of settings | an entry of `PAGES` in `src/core/schema.mjs` | its tile's picture in `src/ui/settings-pictures.mjs` |
| an icon | its Fluent file in `scripts/fluent-icons.mjs`, then run that script; draw it with `icon(name)` of `src/ui/icon.mjs`, so it follows the icon pack | nothing |
| a list that keeps one of its rows in view | a `RowFollow` (`src/ui/row-follow.mjs`), told when the row may be another one | nothing |
| a list that scrolls | call `softEdges(list)` (`src/ui/soft-edges.mjs`) on what scrolls, and it fades where it goes on | nothing |
| how a menu of Firefox's own opens | `OPENING` in `src/hosts/firefox/menu-motion.mjs`, for all of them; Vitre's own are `.vt-menu` in `sidebar.css` | nothing |
| something that flies into the notch | its look in `LOOKS` of `src/ui/flight.mjs` | what sets it off, in `src/ui/page-flights.mjs`, with a switch among the `motion.` settings |
| a place a tab can be dragged to | an object with `target`, `showTarget`, `clearTarget` and `take`, like `src/ui/tile-drop.mjs` | `sidebar.dropPlaces`, in `src/vitre.mjs` |
| something a picture is chosen for | a subject in `src/ui/picture-subjects.mjs` for the one picker | whoever opens the picker |
| a code to leave out of searches | its name in `src/hosts/firefox/search-less.mjs` | nothing |
| something to leave out of Firefox's settings | its name in `LEFT_OUT` of `src/hosts/firefox/settings-less.mjs` | nothing |
| something only the browser can do | an optional part of the contract in `src/core/host.mjs` | a file in `src/hosts/firefox`, and `host.mjs` there |

**What the look decides is read when the look says so.** A setting changes at once and the look a moment later, as a new background or theme fades in. Whoever reads colours off the window listens to `change` of `src/ui/look.mjs`, not to the setting.

**One front for many parts (facade).** The interface knows the browser only as the host, and the browser knows the interface only as what `mount()` returns.

**The hard part is pure.** Rules, layouts and physics are functions in `src/core` that take values and return values, so they are tested without a page. A view asks them and draws the answer. What needs a real window is checked by `scripts/firefox-smoke.mjs` ([building.md](building.md)).

**Measuring is the dear part.** `offsetWidth`, `getBoundingClientRect`, `getComputedStyle` and `getAnimations` make the browser lay out the whole window on the spot when anything changed since the last time, some 5 to 15 ms each. What reacts to changes and measures therefore goes through `oncePerFrame` (`src/core/frame.mjs`), what writes attributes that others watch uses `setAttr` and `setHidden` (`src/ui/dom.mjs`), which leave alone what is so already, and nothing is measured before the styles are in (`measurable`). Without these, Vitre held up the window for about 36 ms with every tab switch; with them, for one or two (issue #226).

**New windows are made of the shared parts**: the glass of `glass.css`, `FloatingPanel` over the page, `Sheet` over the whole window, `Popover` from a button, `RowList`, `Menu` and the tiles of `site-icon.mjs`, which take a site (`{ url, title, icon }`) and know the icon it was given, so they match without trying. Draw with the tokens of `glass.css` and never with a colour of your own: people can give each part of the window its colours (`part-colours.css`), and the tokens are what those change.

**The focus is an outline.** `glass.css` gives it to everything, and shadows are left to the look of a control. One that shows it on a part of itself, such as a tile with a picture, takes the outline off itself and puts it there.

## Memory budget

Speed and security come first and memory right after them. The browser engine dominates memory use, so most savings come from prefs (`engine/prefs/vitre.js`) and from unloading tabs (`src/core/unload.mjs`). The UI itself must stay negligible:

| Rule | Reason |
| --- | --- |
| No frameworks, no runtime dependencies | A framework costs more than the whole Vitre UI |
| No polling loops | Idle CPU wakeups cost battery and keep pages warm |
| Keyed DOM updates | Rebuilding lists churns memory and causes jank |
| Animate only `transform` and `opacity` | Stays on the compositor, no layout or paint. The one exception is the notch, a small box that nothing else is laid out by, which springs its width and height |
| What comes and goes is set on the parts that read it, never on the root | Everything in the window inherits from the root, so a new value there gives each element a new style, which takes longer than a frame (`test/root-style.test.mjs`) |
| Lazy surfaces | The settings page and the launcher DOM are created on first use. The tour is shown once, so its code and styles are only loaded then |

Targets (measured by `npm run bench:memory`, issue #39): the Vitre chrome adds under 5 MB over stock Firefox, and with default unloading a 20 tab session uses at least 30 percent less memory than stock Firefox ESR.

`npm run bench:motion` shows what each movement costs: the most work in one frame, and how many elements got a new style in one go. Run it before and after a change to something that moves (issue #453).

## Decisions

**Firefox ESR rather than release.** ESR changes every year rather than every month, so the patch set stays small and rebases are rare. Security fixes still land in ESR point releases.

**Firefox rather than Chromium.** Firefox lets the whole browser chrome be restyled with HTML, CSS and JS, which the glass UI and the launcher need. Gecko also gives finer control over content processes, which matters for memory.

**No tab bar.** A horizontal strip spends vertical space on every page and does not scale past a dozen tabs. The sidebar scales and hides itself, and the launcher brings tabs to the cursor instead of making the cursor travel to the tabs.

**Host contract.** Keeping Firefox APIs behind a contract lets the UI be built and tested in any browser, and keeps the patch set against Firefox small.
