#!/usr/bin/env bash
# As a person does it: an empty home, the program opened from its folder, nothing that controls it.
dir=$1 out=$2
export HOME="$RUNNER_TEMP/person"; mkdir -p "$HOME"; unset XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME
look() { gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot --method org.gnome.Shell.Screenshot.Screenshot true false "$out/$1.png" > /dev/null; }
close() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval 'global.get_window_actors().forEach(a => a.meta_window.delete(global.get_current_time()))' > /dev/null; }
for f in vitre vitre-bin; do gio info -a standard::content-type,access::can-execute "$dir/$f" | grep :: ; done; dpkg -l shared-mime-info nautilus 2>/dev/null | grep ^ii | cut -c1-60
"$dir/vitre" > "$out/vitre-1.log" 2>&1 & p=$!
sleep 4; look person-1-4s; sleep 5; look person-1-9s; sleep 8; look person-1-17s
find "$HOME" -name "*.desktop" -o -name profiles.ini | sed "s|$HOME|~|"; cat "$HOME/.local/share/applications/vitre.desktop"
close; for _ in $(seq 20); do kill -0 $p 2>/dev/null || break; sleep 0.5; done; kill -0 $p 2>/dev/null && { echo "did not close"; look person-not-closed; kill $p; sleep 2; }
# The second start, by the entry in the menu.
gtk-launch vitre > "$out/vitre-2.log" 2>&1 & sleep 8; look person-2
close; sleep 4; pgrep -f "$dir/vitre" | wc -l
