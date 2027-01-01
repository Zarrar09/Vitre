# Vitre on Linux

Vitre needs a computer with an Intel or AMD processor (x86-64) and a system of 2020 or later, such as Ubuntu 20.04, Debian 11 or Fedora 32. It runs under Wayland and under X11.

There are two files. `Vitre-linux-x64.deb` is a package for Ubuntu, Mint, Debian and what is built on them. `Vitre-linux-x64.tar.xz` is for every other system, and for those who may not install anything: an archive with one folder in it.

## The package

Open `Vitre-linux-x64.deb` with a double click and press **Install**, or run this in the folder it is in:

```sh
sudo apt install ./Vitre-linux-x64.deb
```

Vitre is then in your app menu, and all of its protection is on. **Update** in Vitre fetches every new version, and your system asks for your password to install it.

## The archive

1. Unpack `Vitre-linux-x64.tar.xz` to where it should stay, such as a folder `Apps` in your home folder.
2. Open the folder `vitre` and start the program `vitre` in it, by a double click or with `./vitre` in a terminal.

From then on Vitre is in your app menu, where you can pin it. It puts itself there, and nowhere else. **Settings, About** has the button that makes it your default browser.

**Update** in Vitre puts every new version in the same place. Your tabs, bookmarks and settings are in `~/.config/mozilla/vitre`, not in the folder, so they stay.

## Switching on all of the protection

This is for the archive. The package does it by itself.

Every page in Vitre runs shut off from your system. Ubuntu since 24.04, and some other systems, allow one layer of that only to programs they know by where they are. They do not know what somebody unpacked, so Vitre, like Firefox from an archive, runs without that layer, and tells you so once.

To switch it on, open a terminal in the folder `vitre` and run:

```sh
sudo tee /etc/apparmor.d/vitre > /dev/null << END
abi <abi/4.0>,
include <tunables/global>

profile vitre "$PWD/{vitre,vitre-bin}" flags=(unconfined) {
  userns,
  include if exists <local/vitre>
}
END
sudo apparmor_parser -r /etc/apparmor.d/vitre
```

Then close Vitre and open it again. The file gives the program in this one folder a name, and allows that name what the system withholds from others. If you move the folder, run it again from there.

To see whether it worked, open `about:support` and look for **User Namespaces** under Sandbox: it says true.

## Videos that stay blank

Some sites have their videos in H.264 only. Like Firefox, Vitre plays them with FFmpeg, which most systems have. If such a video stays blank, install it: the package is called `ffmpeg` on most systems, and on Fedora it comes from [RPM Fusion](https://rpmfusion.org/Howto/Multimedia). Then close Vitre and open it again.

## Removing it

**The package:** run `sudo apt remove vitre`.

**The archive:** delete the folder `vitre`, the file `~/.local/share/applications/vitre.desktop`, and, if you made it, `/etc/apparmor.d/vitre`.

Your tabs, bookmarks and settings stay until you delete `~/.config/mozilla/vitre` and `~/.cache/mozilla/vitre`.
