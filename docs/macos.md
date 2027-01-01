# Vitre on macOS

Nobody can download Vitre for a Mac yet. This is what is known about it, what has to be done before anybody can, and what to try by hand.

## Where it stands

Since 2027-01-01 every check of Vitre can run on a Mac of GitHub's: start `.github/workflows/macos.yml` by hand under Actions. It puts Vitre's interface into the pinned Firefox, as `npm run firefox:dev` does on your own computer, opens it in a real window on macOS 15 on Apple silicon, and keeps pictures of the whole screen. Nothing has to be built for that.

Of 162 checks, 148 pass, with almost nothing made for the Mac. The sidebar, the notch, the pet, the settings, the tour, notes, downloads, full screen and the glass look as they do on Windows, with the Mac's own font. Cmd+T, Cmd+L, Cmd+W, Cmd+Shift+F and Cmd+, do what they should when they are really pressed.

## What has to change first

| What | Now | To do |
| --- | --- | --- |
| Keys with Option | Option+S, W, X, P, N and Q are Vitre's. On a Mac they type ß, ∑, ≈, π and others, which nobody could write any more. | Other defaults for the Mac in `src/core/schema.mjs`, such as Ctrl instead of Option, and the tour and the guide with them. |
| Window buttons | The round ones of the Mac come up at the top left when the pointer is there, in their glass pill. The sidebar that stays shows Vitre's own three at the right, as on Windows. | The round ones in the sidebar too, at its left. |
| The menu of a page | The Mac draws it itself, so it has neither Vitre's look nor its movement. Vitre's rows are in it. | Decide whether it stays the Mac's, which is what people know there. |
| Update | Shows the page of the release. | The way of Linux (`folder-updater.mjs`) for an app: take it out of the disk image, and let the two change places. |
| Icons | `scripts/render-branding.mjs` makes none for the Mac. | `firefox.icns`, `document.icns`, `disk.icns`, the background of the disk image and `dsstore`. |
| The custom pointer | Only Windows takes it (`cursors.mjs`). | See whether the engine patch for it works on a Mac. |
| Three checks that may have found something | The Mac paints a colour of its own under Vitre's background; a pinned tab is not under the pointer once the notch has opened; a video that comes back from its small window does not say whether it plays. None of it is to be seen on the pictures. | Look at each on a real Mac. |
| The other 11 checks that fail | They know only Windows and Linux: some press Ctrl where a Mac has Cmd, some look for the menu bar inside the window, some for its buttons at the right. | Press the key of the platform, and leave out what a Mac does not have. |

## To try by hand

On a real Mac, with a notch in its screen if there is one:

1. **First start.** The tour from beginning to end, with a mouse and with a trackpad. Every key it shows is one this keyboard has.
2. **The window.** Move it by each free place, size it at all edges, fill the screen with the green button, and use it beside another app. The three round buttons react wherever they are.
3. **Full screen.** The menu bar slides in over Vitre and covers nothing that is needed. The notch of Vitre and the one of the screen do not meet.
4. **Trackpad.** Two fingers over the sidebar change the space. Over a page they scroll it, and go back and forward at its edge. Two fingers apart make the page larger.
5. **Keyboard.** Every key in Settings, Shortcuts. Option with a letter still types its sign in a page. Cmd+Q, Cmd+H, Cmd+M and Cmd+\` do what they do everywhere.
6. **The menu bar at the top.** Each entry does something, and none says Firefox.
7. **Messages** of a site, with Vitre in front and with another app in front.
8. **Media.** Music from YouTube in the notch, the play key of the keyboard, a video in its small window, and a film that is copy protected.
9. **Camera, microphone, screen.** macOS asks once for each, by the name Vitre. A call in the browser with all three.
10. **Files.** Download something, drag it out of the library into the Finder, drag a file from there into a page, and print to a PDF.
11. **Import** from Safari, Chrome and Firefox. For Safari, macOS wants full disk access.
12. **Two screens,** one sharp and one not: drag the window across.
13. **Battery and memory** over an hour with ten tabs, beside Firefox with the same ones (Activity Monitor).
14. **Light and dark,** changed in the system while Vitre is open. Reduce motion and reduce transparency too.
15. **Intel.** All of this once on an older Mac, if there is one.

## What a download needs

1. **A build.** `engine/mozconfigs/macos` builds for Apple silicon, and a second build with the target in its comment is for Intel; `mach python toolkit/mozapps/installer/unify.py` makes one app of the two. The source asks for the macOS 26.5 SDK, so the Mac needs an Xcode that new. Mozilla builds its own on Linux with that SDK, so the machines that build Vitre for Linux may do as well. Neither has been tried. It will run from macOS 11 on Apple silicon, and from 10.15 on Intel.
2. **A signature.** Without one macOS says the app is damaged or cannot be checked, and the way around that is deep in the system's settings. So unlike on Windows, it cannot go out unsigned. It takes a membership in the Apple Developer Program (99 dollars a year), a Developer ID certificate, and Apple's check of every release (`notarytool`, minutes each). The rules of the signature are in `engine/src/security/mac/hardenedruntime`.
3. **Apple's permission for passkeys.** A browser has to ask for `com.apple.developer.web-browser.public-key-credential`. An app signed with it but without that permission does not start, so leave it out until Apple agrees.
4. **A disk image** with Vitre and a link to Applications, `Vitre.dmg`, called the same in every release, as the files for Windows and Linux are.

The name (`Vitre.app`) and the texts macOS shows when it asks for the camera come from the branding and need nothing more.
