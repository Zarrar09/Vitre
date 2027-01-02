# Trying Vitre

Thank you for trying Vitre. This is an early trial and not the finished browser: things will be missing, and some will break. Keep your usual browser installed, and do not make Vitre the only place where you keep a password or a bookmark yet.

## What you need

Windows 10 or 11, or a Linux of 2020 or later, 64-bit, and about 400 MB of room.

## Installing it

This is the way on Windows. On Linux you open a package or unpack a folder: see [Vitre on Linux](linux.md).

1. Download [Vitre-setup.exe](https://github.com/Zarrar09/Vitre/releases/latest/download/Vitre-setup.exe). It is always the newest version.
2. Your browser may say that the file is not often downloaded. Keep it.
3. Open it. Windows shows a blue window, "Windows protected your PC", because Vitre is not signed yet: a certificate for that costs money each year. Press **More info**, then **Run anyway**. Only do this with a file from [Vitre's releases](https://github.com/Zarrar09/Vitre/releases).
4. Choose where Vitre goes: **Change** picks another folder, or write one in the field. For the folder it suggests, Windows asks for your permission. In a folder of your own it does not have to.
5. Press **Install**, then **Open Vitre**. It starts with a short tour, and everything in it can be skipped.

To check that you have the right file, compare its SHA-256 with the one on the [release's page](https://github.com/Zarrar09/Vitre/releases/latest). In PowerShell: `Get-FileHash .\Vitre-setup.exe`.

## Eleven things to try

1. Take the tour, and pick a look of your own.
2. Move the pointer to the left edge: your tabs come in. **Ctrl+B** keeps them there.
3. **Alt+N** on a page you use a lot pins it to the notch.
4. Play music or a video, go to another tab, and pause it from the notch.
5. **Alt+S** puts a second page beside the first.
6. **Alt+Q** brings your tabs to the pointer. Other shapes for it are under Tabs in the settings.
7. Stroke the pet on the notch, or feed it.
8. **Alt+P** opens a pad to write and draw on.
9. Right click the sidebar and make a second space, then slide over the sidebar with two fingers.
10. Download something large and press **Ctrl+J**. Pause it, go on, and drag a finished file into a folder.
11. Put a photo of yours behind it all: Settings, Appearance, Background.

The [user guide](guide.md) has the rest, with every key.

## What is known to be missing

- There is no Vitre for macOS so far.
- The notice about a new version has a button that installs it, and your tabs and settings stay. Copies called 153.9.0-3 or lower do not have it yet: install the new version over the old one.
- Music on Spotify can stop after a few seconds and skip songs. Films that are copy protected, such as those of Netflix, have not been tried yet.
- There is no syncing with a phone or another computer.
- **Vitre does not warn you about dangerous websites yet.** Chrome and Firefox do that with a list from Google, which Vitre has no key for so far. Be as careful with links and downloads as you would be without that warning.

## Saying what went wrong

Write it down as an [issue](https://github.com/Zarrar09/Vitre/issues), or tell the person you have Vitre from. What helps most is what you did right before, what you expected, and a picture of it (Windows+Shift+S on Windows, Print on most Linux desktops). Add the version from Settings, About, and on Linux which desktop you use. Small things count too: something that is ugly, slow, or in the way.

## Removing it

On Linux, see [Vitre on Linux](linux.md#removing-it). On Windows: Settings, Apps, Vitre, Uninstall. Your tabs and settings are in `%APPDATA%\Mozilla\Vitre`; delete that folder as well if you want nothing left.

## What it is made of

Vitre is built on Firefox ESR and is free software under the [MPL-2.0](../LICENSE), and [uBlock Origin](https://github.com/gorhill/uBlock) comes with it under the GPL-3.0. Mozilla does not make or endorse Vitre.

Firefox's usage and crash reports are switched off, and Vitre sends nothing of the kind by itself. After a crash you can [tell us with one press](guide.md#after-a-crash). Mozilla cannot change Vitre from afar either: the ways it has for that in Firefox are off.

What Vitre does ask the internet for by itself:

- **From GitHub:** once a day, whether there is a new version of Vitre. Settings, About turns that off.
- **For uBlock Origin:** its lists of ads and trackers, from the places that keep them, and new versions of it and of your other extensions, from Mozilla.
- **From Mozilla, as Firefox does:** lists of revoked certificates, harmful extensions and trackers, the icons of search engines, which country you are in, and whether a Wi-Fi wants you to sign in first. A connection stays open for the notifications of websites and for news of those lists.
- **For video:** the part for calls from Cisco and the one for protected video, such as films, from Google.
