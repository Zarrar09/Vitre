# Releasing Vitre

A Vitre release is a Windows installer and a portable zip, built locally from `main` (see [building.md](building.md) for why they are not built in CI yet), with a `SHA256SUMS` file. It can hold an archive for Linux, which GitHub builds. Vitre counts its own versions: 1.09, then 1.10, then 1.11, whatever Firefox ESR it is built on. The release is called `Vitre 1.10`, and that title is where Vitre reads the newest version from. Its tag holds the engine and a number that goes up with the version: 1.10 on Firefox 153.9.0 is `v153.9.0-10`. Copies from before 1.09 only look at the tag, so it has to go on like that (`tagOf` in `scripts/release.mjs`).

Every published release reaches users through the release notice (see the user guide), so only publish what has been through this list.

## Checklist

1. **Engine.** `npm run engine:check`. If there is a newer ESR point release, move to it first, as [building.md](building.md#moving-to-a-new-esr) describes, through a pull request into `dev`. Security fixes are the main reason for a release, so do not wait for other work.
2. **Version.** Raise `pref("vitre.version", "1.09");` in `engine/prefs/vitre.js` by one. The build, the installer and the release are all named after this pref, and the release notice stops showing once a user is on the release.
3. **Main.** Merge `dev` into `main` through a pull request with green CI. Check out `main` and pull it.
4. **Build.** With the signing certificate set up (below), `npm run engine:build -- --release --from import`. Use `--from fetch` after an engine move. The build log says whether it is signing.
5. **Smoke test.** `node scripts/firefox-smoke.mjs --built --firefox engine/src/obj-r/dist/bin` passes every check. A fix that comes out of this or the next step goes in with `npm run engine:build -- --release --repack` (see [building.md](building.md)).
6. **Installer.** Install silently into a scratch folder, run the smoke test against that folder, and uninstall:
   ```
   vitre-<version>.en-US.win64.setup.exe /S /InstallDirectoryPath=<folder> /DesktopShortcut=false /StartMenuShortcut=false /TaskbarShortcut=false
   node scripts/firefox-smoke.mjs --built --firefox <folder>
   <folder>\uninstall\helper.exe /S
   ```
   Then install once with its window, into the folder it suggests, which needs the permission of an administrator.
7. **Memory.** `npm run bench:memory -- --firefox <Firefox ESR folder> --pages local`, with stock Firefox of the same ESR version, and the same with `--tabs 4`. Vitre should stay below stock as [memory.md](memory.md) records. A change of more than a few percent needs a reason before release.
8. **Linux.** Start `.github/workflows/release.yml` on `main` under Actions, with `optimised`, and let every check pass. Look at the pictures of GNOME and KDE among its files, and download `vitre-linux` and `vitre-linux-deb`. Once one release had a build for Linux, every later one needs both files: **Update** there looks for the one it came from in the latest release, and shows only the page of the release when it is missing.
9. **Collect.** `npm run release` copies the installer and zip to `dist/release/<version>` under release names. The installer has the same name in every release, `Vitre-setup.exe`, since the README links to the one of the latest release and Vitre's own **Update** button looks for it by that name. With `-- --linux <archive> --deb <package>` it takes the build for Linux along, as `Vitre-linux-x64.tar.xz` and `Vitre-linux-x64.deb` for the same reasons. It also writes `SHA256SUMS`, and says whether the installer is signed.
10. **Publish.** `npm run release -- --publish` checks that the working tree is clean and on `origin/main`, then opens a **draft** GitHub release with the files, the checksums and short notes. A draft is invisible to users and to the release notice. Read it over on GitHub, add what changed, leave the title and the tag as they are. Then start `.github/workflows/setup.yml` under Actions with its tag: it puts the draft's setup over older releases on a Windows that is nobody's, through its window and through **Update**, and removes it again. Publish the release on GitHub when that passes. That starts `.github/workflows/update.yml`, where the release before it for Linux finds the new one on GitHub and updates itself: look at it a few minutes later.

## Signing

Without a signature Windows SmartScreen warns about an unknown publisher on every download. The build signs when a code signing certificate is configured, and only then:

| Variable | Meaning |
| --- | --- |
| `VITRE_SIGN_PFX` | Path to a `.pfx` file with the certificate and key |
| `VITRE_SIGN_PASSWORD` | Its password, if it has one |
| `VITRE_SIGN_THUMBPRINT` | Instead of a `.pfx`: the SHA-1 thumbprint of a certificate in the Windows certificate store, which is how certificates on a hardware token are used |
| `VITRE_SIGN_TIMESTAMP` | RFC 3161 timestamp server, by default DigiCert's |
| `VITRE_SIGNTOOL` | `signtool.exe`, by default the newest one `mach bootstrap` installed in `~/.mozbuild` |

With a certificate, the build signs every program and library in the build that has no signature Windows trusts (the Microsoft runtime files keep theirs) before packaging, then the setup program, then the installer. The timestamp keeps the signatures valid after the certificate expires.

Code signing certificates are issued only after the publisher's identity is checked. Since June 2023 the private key must live on a hardware token or in a cloud signing service, so plan for that when buying one. SmartScreen also weighs the reputation a publisher builds up over downloads, so the first signed releases can still show a warning for a while.
