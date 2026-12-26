# Vitre branding overlay

Firefox needs a full branding folder (icons, installer art, manifests). Instead of copying all of it here, the import step (`npm run engine:import`) copies `browser/branding/unofficial` from the Firefox source to `browser/branding/vitre` and then writes the files in this folder on top of it.

| File | Purpose |
| --- | --- |
| `configure.sh` | Display name and remoting name used by the build |
| `locales/en-US/brand.ftl` | Product names shown in the UI |
| `locales/en-US/brand.properties` | Older string bundle form of the same names |
| `pref/firefox-branding.js` | Branding prefs such as the default home page |

## Icons and images

Every image here is rendered from the SVG mark in `engine/branding/art` (`vitre.svg`, `vitre-small.svg` for the sizes up to 32 pixels and for the program's icon at every size, and `vitre-private.svg` for private browsing) by:

```
node scripts/render-branding.mjs --firefox <Firefox or Vitre folder>
```

It writes the app and window icons (`firefox.ico`, `default16.png` to `default256.png` and the rest), the Start menu tiles, the about dialog logo and wordmark, and the installer icon and images (`setup.ico`, `wizHeader.bmp`, `wizWatermark.bmp`). The import puts `setup.ico` where the installer wizard reads it, and the installer step puts it on a copy of the self extracting stub, whose own icon is Firefox's. The rendered files are committed, so a build never needs the script; rerun it after changing the art. File names follow `browser/branding/unofficial`, so anything not rendered here (macOS art for now) still comes from there.
