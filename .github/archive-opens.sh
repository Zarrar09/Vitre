#!/usr/bin/env bash
# Opens a page with the unpacked Vitre in a system that has only what it needs to. Runs as root in a
# container (linux.yml).
#
#   archive-opens.sh FOLDER     FOLDER: an unpacked Vitre
set -u
vitre=$1
. /etc/os-release
quiet() { "$@" > /tmp/out.txt 2>&1 || { tail -n 15 /tmp/out.txt; return 1; }; }
if command -v apt-get > /dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  # What is no longer looked after has moved to the archive.
  grep -q bullseye /etc/os-release && echo 'deb [trusted=yes] http://archive.debian.org/debian bullseye main' > /etc/apt/sources.list
  quiet apt-get -o Acquire::Check-Valid-Until=false update -q
  quiet apt-get install -y -q --no-install-recommends libgtk-3-0 libx11-xcb1 libasound2 file || quiet apt-get install -y -q --no-install-recommends libgtk-3-0t64 libx11-xcb1 libasound2t64 file
elif command -v dnf > /dev/null; then quiet dnf install -y gtk3 libX11-xcb alsa-lib file findutils
elif command -v zypper > /dev/null; then quiet zypper -n install libgtk-3-0 libX11-xcb1 libasound2 file findutils
else quiet pacman -Sy --noconfirm gtk3 alsa-lib file; fi || { echo "$PRETTY_NAME: its own packages did not come"; exit 3; }
# libonnxruntime is only for Firefox's models that run on the computer, which need a system of 2022.
missing=$(LD_LIBRARY_PATH=$vitre find "$vitre" -maxdepth 2 -type f \( -name '*.so' -o -name 'vitre*' \) ! -name 'libonnxruntime.so' -exec ldd {} + 2>&1 | grep -E 'not found|no version' | sort -u)
[ -z "$missing" ] || { echo "$PRETTY_NAME, missing: $missing"; exit 1; }
export HOME=/tmp/home; mkdir -p "$HOME"; cd /tmp
echo '<body style="background: teal"><h1>Here</h1>' > page.html
timeout 90 "$vitre/vitre" --headless --screenshot /tmp/page.png --window-size 800,600 file:///tmp/page.html 2>&1 | tail -n 5
file page.png | grep -q '800 x 600' || { echo "$PRETTY_NAME: no page"; exit 1; }
echo "$PRETTY_NAME: every library is there, and a page opened"
