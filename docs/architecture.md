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
| `bookmarks` | optional: the browser's bookmarks, one folder at a time, insert, rename, move, remove with undo, search, open in a tab, and change events |
| `history` | optional: search visited pages, best first; read them by day, a part at a time, and remove them |
| `spaces` | optional: separate sets of tabs: list, switch, add, rename, remove |

`harness/mock-host.mjs` keeps tabs in memory and prefs in `localStorage`. `src/hosts/firefox/host.mjs` maps the same contract onto `gBrowser` and `Services.prefs`.

A split window is made of small parts: `src/core/tiles.mjs` has the rules (which tile goes where, what moving one does), `src/hosts/firefox/tiles.mjs` applies them on top of Firefox's split view, `tile-focus.mjs` makes the tile under the pointer the active one, `tile-bar.mjs` puts the address bar over it, and `src/ui/split-picker.mjs` asks which tab goes in.

Spaces, the separate sets of tabs, are made the same way: `src/core/spaces.mjs` has the list and what can be done with it, `src/core/swipe.mjs` reads a touchpad swipe out of wheel events, `src/hosts/firefox/spaces.mjs` hides the tabs of the spaces that are not on screen and saves all of it with the session, and `src/ui/space-switcher.mjs` is the row in the sidebar. `TabModel.list()` has the tabs of the space on screen, and `all()` those of every space.

### 3. Engine layer

`engine/firefox.json` pins the Firefox ESR version. Two paths load Vitre into Firefox:

- **Dev loader** (`engine/dev`, `npm run firefox:dev`). An autoconfig bootstrap registers `chrome://vitre/` against a copy of `src/` in the profile's chrome folder and loads the entry module into every browser window of a stock Firefox ESR install. The copy is there because the pointer actor also runs in sandboxed content processes, which cannot read the working tree. No compile step: rerunning the command refreshes the copy.
- **Fork build** (`npm run engine:fetch`, `npm run engine:import`, then `mach build`). The UI is copied into `browser/base/content/vitre`, registered in `jar.mn`, and `browser.xhtml` is patched to load it. This is the release path.

## Memory budget

Low RAM is the top priority. The browser engine dominates memory use, so most savings come from prefs (`engine/prefs/vitre.js`) and from unloading tabs (`src/core/unload.mjs`). The UI itself must stay negligible:

| Rule | Reason |
| --- | --- |
| No frameworks, no runtime dependencies | A framework costs more than the whole Vitre UI |
| No polling loops | Idle CPU wakeups cost battery and keep pages warm |
| Keyed DOM updates | Rebuilding lists churns memory and causes jank |
| Animate only `transform` and `opacity` | Stays on the compositor, no layout or paint |
| Lazy surfaces | The settings page and the launcher DOM are created on first use |

Targets (measured by `npm run bench:memory`, issue #39): the Vitre chrome adds under 5 MB over stock Firefox, and with default unloading a 20 tab session uses at least 30 percent less memory than stock Firefox ESR.

## Decisions

**Firefox ESR rather than release.** ESR changes every year rather than every month, so the patch set stays small and rebases are rare. Security fixes still land in ESR point releases.

**Firefox rather than Chromium.** Firefox lets the whole browser chrome be restyled with HTML, CSS and JS, which the glass UI and the launcher need. Gecko also gives finer control over content processes, which matters for memory.

**No tab bar.** A horizontal strip spends vertical space on every page and does not scale past a dozen tabs. The sidebar scales and hides itself, and the launcher brings tabs to the cursor instead of making the cursor travel to the tabs.

**Host contract.** Keeping Firefox APIs behind a contract lets the UI be built and tested in any browser, and keeps the patch set against Firefox small.
