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

1. Update `engine/firefox.json` with the new version and the SHA-256 from Mozilla's `SHA256SUMS` file.
2. `npm run engine:fetch -- --force` and `npm run engine:import`.
3. Rebase anything in `engine/patches` and check the Firefox host adapter against API changes in `gBrowser`.
