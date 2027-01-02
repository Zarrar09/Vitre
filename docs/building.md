# Building and running Vitre

There are three ways to run Vitre, from quickest to most complete.

## 1. Dev harness (any browser)

```
npm run dev
```

Opens a fake browser window at http://localhost:5178 with the real Vitre sidebar, launcher and settings running against a mock host. Use it for all UI work.

## 2. Dev loader (stock Firefox ESR)

Download Firefox ESR 153 from mozilla.org and extract or install it somewhere you can write to (a portable copy works well). Then:

```
npm run firefox:dev -- --firefox "C:/tools/firefox-esr"
```

This copies an autoconfig bootstrap into that Firefox folder, creates `.vitre-profile` with Vitre's prefs, copies `src/` into the profile's `chrome/vitre` folder, and launches Firefox with Vitre loaded. Run the command again to pick up changes: it refreshes the copy before launching. The copy is needed because web pages run in sandboxed processes that may only read a few places, the profile's chrome folder among them, and part of Vitre runs inside every page. The bootstrap does nothing for profiles without that folder, and this removes it:

```
npm run firefox:dev -- --firefox "C:/tools/firefox-esr" --remove
```

### Smoke test

CI boots Vitre in a real Firefox ESR and checks that it works. The same two scripts run locally:

```
node scripts/fetch-firefox.mjs
node scripts/firefox-smoke.mjs --firefox .firefox/esr/extract/core --headless --shots .firefox/shots
```

`fetch-firefox.mjs` downloads the pinned ESR build for this platform from archive.mozilla.org into `.firefox/esr` (`--dest` to change it), checks it against Mozilla's `SHA256SUMS` before anything in it runs, unpacks it without installing, and prints the folder to pass as `--firefox`. Only Windows is covered so far: there the installer is unpacked with `/ExtractDir`, which cannot take a path with spaces.

`firefox-smoke.mjs` makes a throwaway profile, installs the dev loader and the UI, starts Firefox with Marionette on port 2829 (`--port` to change it) and prints a PASS or FAIL line for each check: Vitre mounts, the tab strip is hidden, the sidebar and notch exist, a new tab appears in Vitre's tab model and leaves it when closed, the launcher and the settings page open and close, and no errors from `chrome://vitre/` reached the browser console. With `--shots` it saves a screenshot of the window after each stage, plus `results.txt`, `console-errors.json` and `firefox.log`. It stops only the Firefox it started, by process id, and refuses to start if something already answers on the port, so it is safe to run next to a dev session. It exits non-zero when a check fails. `--part 2/4` does every fourth check: four runs side by side, each with its own `--port`, do them all in a fraction of the time. `--only clock` does those with that in their name, for the one you are working on. In CI all of it runs on Windows and on Linux, and the screenshots are uploaded as `firefox-smoke-<system>-<part>`.

## 3. Fork build

This is how release builds are made: Firefox ESR compiled from source with Vitre built in. On Windows, install [MozillaBuild](https://wiki.mozilla.org/MozillaBuild) first, into the default `C:\mozilla-build`. It works without admin rights. Then, from any terminal in the repository:

```
npm run engine:build
```

It runs these steps in order and stops at the first one that fails:

| Step | What it does |
| --- | --- |
| `fetch` | Downloads the pinned ESR source (about 800 MB), checks its SHA-256 and extracts it to `engine/src` |
| `import` | Copies the Vitre UI, prefs, branding and mozconfigs into the tree |
| `bootstrap` | `mach bootstrap` downloads the compilers, Rust and the Windows SDK into `~/.mozbuild` (once per machine) |
| `build` | `mach build` with `vitre-mozconfigs/<platform>` |
| `package` | `mach package`: a zip on Windows, a tarball on Linux, in `engine/src/obj-vitre/dist` |
| `installer` | Windows only: `mach repackage installer` makes the setup program in `obj-vitre/dist/install/sea`, from a copy of Mozilla's self extracting stub with Vitre's icon |
| `window` | Windows only: packs that setup program into Vitre's own window, `obj-vitre/dist/install/*.setup.exe`, which is the one for people. The window is [a page](../engine/installer/page) and [a small program](../engine/installer/window.nsi) around it. For work on it, `--only window` takes seconds. Its light is drawn by `scripts/render-installer.mjs` It can tell an older, the same and a newer Vitre in the folder apart by when each was built, never puts an old one over a newer one, and says that it is done only after it looked at every file |

`--release` makes the build that people install: optimised across files at link time, and by a recording of a run of the browser, which takes two builds ([release](../engine/mozconfigs/release)). It goes into a folder of its own, `obj-r`, so the quick build for development stays as it is. `--release --repack` packs that again within minutes when only files changed that are not compiled: Vitre's own, prefs, pictures and patches of scripts, styles and the installer. It is for what turns up while a release is being tried. The build number stays, by which a profile knows whether the interface it has cached is still right, so once anyone has a release, the next one is built in full. `--from <step>` resumes at a step, `--only <step>` repeats one, and `--mozillabuild <folder>` points at another MozillaBuild. On Windows mach runs inside MozillaBuild's shell, so the command works from PowerShell or Git Bash.

It takes 86 minutes on half the threads of a Ryzen 7 7800X3D, and is worth them. Measured on 2026-12-22 with the same Vitre in both builds, next to stock Firefox of the same version (milliseconds, without a window, middle of each run):

| | Development | Release | Stock Firefox |
| --- | --- | --- | --- |
| A page builds 9,000 cells | 57 | 38 | 34 |
| It lays them out 24 times | 534 | 297 | 273 |
| It reads them from HTML | 24 | 14 | 14 |
| JSON | 27 | 20 | 19 |
| Text and regular expressions | 33 | 26 | 25 |
| Drawing on a canvas | 14 | 11 | 11 |
| A new window | 155 | 129 | 79 |
| Start until the tabs are there | 479 | 446 | 358 |

A tab switch takes 9 to 12 ms in both. So judge speed by a release build only. Pages are nearly as fast there as in Firefox, whose build also covers its Rust code. What is left in the last two rows is mostly Vitre's own window.

Keep the repository in a short folder on Windows: `engine\src` may be at most 48 characters long for `--release` and 57 without. Firefox's deepest files would otherwise pass the 259 characters that `make` can open, and the script says so before it starts.

The first full build on a Ryzen 7 7800X3D with 32 GB of RAM (2026-12-11) took 99 minutes for the bootstrap, almost all of it downloads, then 30 minutes to compile, 2 minutes to package and 1 minute for the installer. Later builds skip the bootstrap, and `mach build` only rebuilds what changed. The program icons are the exception: mach does not see a changed icon, so the build step deletes the resource files that hold them whenever the branding is newer. The source tree and build need about 40 GB of disk, the toolchains a few more. The package is about 125 MB and the installer about 85 MB.

Check a build with the smoke test. `--built` installs nothing, because the UI and prefs are part of the build, and adds a check that the build carries Vitre's name, prefs, load script and profile folder:

```
node scripts/firefox-smoke.mjs --built --firefox engine/src/obj-vitre/dist/bin
```

The installer also takes Firefox's silent install options, which is handy for checking it: `/S /InstallDirectoryPath=<folder> /DesktopShortcut=false /StartMenuShortcut=false /TaskbarShortcut=false`. `<folder>\uninstall\helper.exe /S` removes it again. `/update=<folder>` is how Vitre starts it for an update: with its window, but without a question.

### Identity

A Vitre build is named Vitre everywhere the user sees it: the window, the about dialog, the installer and Add or Remove Programs. Its binary is `vitre.exe`, and its profiles live in `%APPDATA%\Mozilla\Vitre` on Windows and `~/.config/mozilla/vitre` on Linux, apart from Firefox's, so installing Vitre never touches Firefox or its profiles. The vendor stays `Mozilla` on purpose: Firefox's Windows installer writes about 90 registry paths under `Software\Mozilla`, and a different vendor would split the installer and the browser across two places.

### Google keys

Safe Browsing (phishing and malware protection) and Google location lookups need API keys licensed to Vitre; Mozilla's keys are for Firefox only. Without keys both stay off. To build with them, put each key in a file and set these before `npm run engine:build`:

| Variable | Key |
| --- | --- |
| `VITRE_SAFEBROWSING_KEYFILE` | Google Safe Browsing API key |
| `VITRE_LOCATION_KEYFILE` | Google location service API key |

### Release builds in CI

`.github/workflows/release.yml` builds Vitre for Linux on GitHub, started by hand under Actions, and runs every check on it four times: headless, on a small desktop under X11, and on GNOME and on KDE under Wayland. `.github/desktop.sh` starts those on a screen nobody sees and takes pictures of all of it, for what the checks cannot tell: the window's corners, its shadow and what shows through. `scripts/folder-update-check.mjs` then puts the build over itself the way **Update** does. With the number of an earlier run as `build` it checks what that run built, which takes minutes and not an hour. With `optimised` it builds twice, as `--release` does, for a build that people install. The builds for Windows are made locally, as they need MozillaBuild. [releasing.md](releasing.md) has the checklist and the signing setup.

### Linux as people use it

Those checks look at Vitre from the inside. `.github/workflows/linux.yml` uses it from the outside, with a mouse and a keyboard that the system cannot tell from real ones. Start it by hand under Actions, with the number of a run of `release.yml` as `build`; the branch's `src` goes into that build. `scripts/people` has a file for each part:

| Part | What happens in it |
| --- | --- |
| `day` | Typing an address, menus, the clipboard, downloads, saving and printing a page, F11, moving and sizing the window |
| `links` | The app menu, the default browser and links from other programs, in folders with spaces and signs in their names, and what comes back after closing |
| `corners` | The window's buttons wherever a desktop puts them |
| `first` | The very first start, and the tour from its first page to its last |
| `formats` | Films and music in the usual formats, with and without the decoders of the system |
| `lasting` | Vitre and its pages are killed, files in the profile are broken, and thirty tabs stay in use for minutes |

It does so on XFCE, GNOME and KDE, also with the screen at 125 % and 200 %, and opens Vitre on systems from 2020 to today. The pictures of a run are among its artifacts. `scripts/people/run.mjs` takes over the mouse and ends programs, so it refuses to run outside CI unless it is told to.

## Moving to a new ESR

1. `npm run engine:pin -- <version>` reads that version's `SHA256SUMS` from archive.mozilla.org and rewrites `engine/firefox.json` (version, channel, source URL, SHA-256 and checksum list). It stops without changing anything if the version is not published or its source is not listed.
2. `npm run engine:fetch` downloads and verifies the new source, then `npm run engine:import` copies Vitre into it.
3. `node scripts/check-import.mjs` checks the result: the two script tags in `browser.xhtml`, the Vitre entries in `jar.mn`, the prefs block in `firefox.js` and `browser/branding/vitre`. Before the import, `node scripts/check-import.mjs anchors` names any file or anchor that Firefox has moved.
4. Rebase anything in `engine/patches` and check the Firefox host adapter against API changes in `gBrowser`.

### Watching for new releases

Firefox ESR gets security fixes in point releases about every four weeks, so Vitre needs to follow them closely.

`npm run engine:check` compares the pin with Mozilla's release data (`firefox_versions.json` and `firefox.json` on product-details.mozilla.org). It lists newer point releases on the pinned branch with the SHA-256 of their source. A newer ESR branch, such as `esr165` while Vitre is on `esr153`, is only reported as information, because that is a bigger move than a point release. Add `--json` for the machine readable form.

`.github/workflows/esr-watch.yml` runs the check every day and can be started by hand from the Actions tab. For each new point release it opens one issue titled "Move to Firefox <version>" with the version, the source SHA-256 and the steps above. It does not open a second issue when one with the same title exists, open or closed. A release that Mozilla lists before its files are on archive.mozilla.org is skipped and picked up on a later run.

CI also runs the import against the pinned source on Linux whenever `engine/`, `src/` or the import scripts change. The source download is cached by the content of `engine/firefox.json`.
