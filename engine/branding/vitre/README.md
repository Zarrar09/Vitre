# Vitre branding overlay

Firefox needs a full branding folder (icons, installer art, manifests). Instead of copying all of it here, the import step (`npm run engine:import`) copies `browser/branding/unofficial` from the Firefox source to `browser/branding/vitre` and then writes the files in this folder on top of it.

| File | Purpose |
| --- | --- |
| `configure.sh` | Display name and remoting name used by the build |
| `locales/en-US/brand.ftl` | Product names shown in the UI |
| `locales/en-US/brand.properties` | Older string bundle form of the same names |
| `pref/firefox-branding.js` | Branding prefs such as the default home page |

## Icons

Until Vitre has its own artwork the unofficial Firefox icons are used. Place replacements here with the same file names as `browser/branding/unofficial` (for example `default16.png` to `default256.png`, `firefox.ico`, `firefox.icns`) and the import step will copy them over.
