#!/usr/bin/env bash
# Puts the src and the default settings of this branch into a build of Vitre that lies unpacked in a folder.
# What is only in those is checked in minutes this way, and not after an hour of building.
#
#   .github/own-src.sh FOLDER
set -eu
ja="$1/browser/omni.ja" all=$(mktemp -d)
# Firefox orders the archive for a fast start, which unzip warns about.
unzip -q "$ja" -d "$all" || [ $? -le 2 ]
own="$all/chrome/browser/content/browser/vitre"
test -f "$own/vitre.mjs"
rm -r "$own" "$ja"
cp -r src "$own"
cat engine/prefs/vitre.js >> "$all/defaults/preferences/firefox.js"   # of two for the same setting the later one counts
ja=$(realpath "$(dirname "$ja")")/omni.ja
cd "$all" && zip -qr9XD "$ja" .
