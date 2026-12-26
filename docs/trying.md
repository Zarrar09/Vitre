# Trying Vitre

Thank you for trying Vitre. This is an early trial and not the finished browser: things will be missing, and some will break. Keep your usual browser installed, and do not make Vitre the only place where you keep a password or a bookmark yet.

## What you need

Windows 10 or 11, 64-bit, and about 400 MB of room.

## Installing it

1. Download `Vitre-<version>-win64-setup.exe` from the link you were given.
2. Your browser may say that the file is not often downloaded. Keep it.
3. Open it. Windows shows a blue window, "Windows protected your PC", because Vitre is not signed yet: a certificate for that costs money each year. Press **More info**, then **Run anyway**. Only do this with a file from the link you were given.
4. Vitre opens with a short tour. Everything in it can be skipped.

To check that you have the right file, compare it with `SHA256SUMS` on the download page. In PowerShell: `Get-FileHash .\Vitre-<version>-win64-setup.exe`.

## Ten things to try

1. Take the tour, and pick a look of your own.
2. Move the pointer to the left edge: your tabs come in. **Ctrl+B** keeps them there.
3. **Alt+N** on a page you use a lot pins it to the notch.
4. Play music or a video, go to another tab, and pause it from the notch.
5. **Alt+S** puts a second page beside the first.
6. **Alt+Space** brings your tabs to the pointer. Other shapes for it are under Tabs in the settings.
7. Stroke the pet on the notch, or feed it.
8. **Alt+P** opens a pad to write and draw on.
9. Right click the sidebar and make a second space, then slide over the sidebar with two fingers.
10. Put a photo of yours behind it all: Settings, Appearance, Background.

The [user guide](guide.md) has the rest, with every key.

## What is known to be missing

- It is only made for Windows so far.
- It does not update by itself. It tells you when there is a new version, and you install that over the old one. Your tabs and settings stay.
- Films and music that are copy protected, such as Netflix and Spotify, have not been tried yet.
- There is no syncing with a phone or another computer.
- **Vitre does not warn you about dangerous websites yet.** Chrome and Firefox do that with a list from Google, which Vitre has no key for so far. Be as careful with links and downloads as you would be without that warning.

## Saying what went wrong

What helps most is what you did right before, what you expected, and a picture of it (Windows+Shift+S). Add the version from Settings, About. Small things count too: something that is ugly, slow, or in the way.

## Removing it

Windows Settings, Apps, Vitre, Uninstall. Your tabs and settings are in `%APPDATA%\Mozilla\Vitre`; delete that folder as well if you want nothing left.

## What it is made of

Vitre is built on Firefox ESR and is free software under the [MPL-2.0](../LICENSE), and [uBlock Origin](https://github.com/gorhill/uBlock) comes with it under the GPL-3.0. Mozilla does not make or endorse Vitre.

Firefox's usage and crash reports are switched off, and Vitre has none of its own. What it does ask for by itself: once a day whether GitHub has a new version of Vitre, which can be turned off under Settings, About; and, as in Firefox, updates for extensions and for the lists that block ads and trackers.
