#!/usr/bin/env bash
# Installs the package in a system that has nothing yet, looks whether every library is there, and opens a
# page. Runs as root in a container (release.yml), with the package beside it.
set -eu
here=$(dirname "$0")
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q --no-install-recommends "$here/Vitre-linux-x64.deb" file
# Its own ones it finds by itself, as it knows its folder.
missing=$(LD_LIBRARY_PATH=/opt/vitre find /opt/vitre -type f \( -name '*.so' -o -name 'vitre*' \) -exec ldd {} + 2> /dev/null | grep 'not found' | sort -u || true)
[ -z "$missing" ] || { echo "Missing: $missing"; exit 1; }
cd /tmp
echo '<body style="background: teal"><h1>Here</h1>' > page.html
timeout 90 vitre --headless --screenshot /tmp/page.png --window-size 800,600 file:///tmp/page.html
file page.png
apt-get purge -y -q vitre > purge.txt 2>&1 || { cat purge.txt; exit 1; }
if [ -e /opt/vitre ]; then
  cat purge.txt
  echo 'Left behind:'
  find /opt/vitre -ls | head -n 20
  exit 1
fi
. /etc/os-release
echo "$PRETTY_NAME: installed, opened a page, and gone again"
