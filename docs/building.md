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

`firefox-smoke.mjs` makes a throwaway profile, installs the dev loader and the UI, starts Firefox with Marionette on port 2829 (`--port` to change it) and prints a PASS or FAIL line for each check: Vitre mounts, the tab strip is hidden, the sidebar and notch exist, a new tab appears in Vitre's tab model and leaves it when closed, the launcher and the settings page open and close, and no errors from `chrome://vitre/` reached the browser console. With `--shots` it saves a screenshot of the window after each stage, plus `results.txt`, `console-errors.json` and `firefox.log`. It stops only the Firefox it started, by process id, and refuses to start if something already answers on the port, so it is safe to run next to a dev session. It exits non-zero when a check fails. In CI the screenshots are uploaded as the `firefox-smoke-windows-latest` artifact.

## 3. Fork build

```
npm run engine:fetch     # downloads and verifies the pinned ESR source into engine/src
npm run engine:import    # copies Vitre, prefs, branding and mozconfigs into it
cd engine/src
./mach bootstrap
MOZCONFIG=vitre-mozconfigs/linux ./mach build      # or windows, macos
./mach run
./mach package
```

On Windows, run the `mach` commands from MozillaBuild. A full build needs about 40 GB of disk and takes one to three hours depending on the machine. Tagged releases run the same steps in `.github/workflows/release.yml`.

## Moving to a new ESR

1. `npm run engine:pin -- <version>` reads that version's `SHA256SUMS` from archive.mozilla.org and rewrites `engine/firefox.json` (version, channel, source URL, SHA-256 and checksum list). It stops without changing anything if the version is not published or its source is not listed.
2. `npm run engine:fetch` downloads and verifies the new source, then `npm run engine:import` copies Vitre into it.
3. `node scripts/check-import.mjs` checks the result: the boot script tag in `browser.xhtml`, the Vitre entries in `jar.mn`, the prefs block in `firefox.js` and `browser/branding/vitre`. Before the import, `node scripts/check-import.mjs anchors` names any file or anchor that Firefox has moved.
4. Rebase anything in `engine/patches` and check the Firefox host adapter against API changes in `gBrowser`.

### Watching for new releases

Firefox ESR gets security fixes in point releases about every four weeks, so Vitre needs to follow them closely.

`npm run engine:check` compares the pin with Mozilla's release data (`firefox_versions.json` and `firefox.json` on product-details.mozilla.org). It lists newer point releases on the pinned branch with the SHA-256 of their source. A newer ESR branch, such as `esr165` while Vitre is on `esr153`, is only reported as information, because that is a bigger move than a point release. Add `--json` for the machine readable form.

`.github/workflows/esr-watch.yml` runs the check every day and can be started by hand from the Actions tab. For each new point release it opens one issue titled "Move to Firefox <version>" with the version, the source SHA-256 and the steps above. It does not open a second issue when one with the same title exists, open or closed. A release that Mozilla lists before its files are on archive.mozilla.org is skipped and picked up on a later run.

CI also runs the import against the pinned source on Linux whenever `engine/`, `src/` or the import scripts change. The source download is cached by the content of `engine/firefox.json`.
