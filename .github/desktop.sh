#!/usr/bin/env bash
# Runs a command on a desktop that nobody sees, and keeps pictures of the whole screen. The checks see only
# the inside of the window; its corners, its shadow and what shows through are the desktop's.
#
#   .github/desktop.sh xfce|gnome|kde FOLDER command …
#
# xfce is a small desktop under X11. gnome and kde run as most people have them, with Wayland.
# DESKTOP_SCALE=1.25 draws everything larger there, as people with a fine screen have it.
# Every real desktop says its name, and only then does a window draw its own title bar.
set -u
desktop=$1 pictures=$2
size=1600x1000 scale=${DESKTOP_SCALE:-1}
[ "$scale" = 1 ] || size=2560x1600

if [ -z "${DESKTOP_RUNS:-}" ]; then
  export DESKTOP_RUNS=1
  mkdir -p "$pictures"
  if [ "$desktop" = xfce ]; then
    export XDG_CURRENT_DESKTOP=XFCE
    exec xvfb-run -s "-screen 0 ${size}x24" dbus-run-session -- bash "$0" "$@"
  fi
  # KWin draws into an X11 screen here, which is how a picture of it can be taken.
  [ "$desktop" = kde ] && [ -z "${DISPLAY:-}" ] && { unset DESKTOP_RUNS; exec xvfb-run -s "-screen 0 ${size}x24" bash "$0" "$@"; }
  export SCREEN_OF_KDE=${DISPLAY:-}
  unset DISPLAY
  export XDG_SESSION_TYPE=wayland MOZ_ENABLE_WAYLAND=1 WAYLAND_DISPLAY=wayland-vitre
  exec dbus-run-session -- bash "$0" "$@"
fi
shift 2

take() { :; }
case "$desktop" in
  xfce)
    xfwm4 --compositor=on &
    # Tells every window the settings of this desktop, such as its theme.
    command -v xfsettingsd > /dev/null && xfsettingsd --no-daemon > "$pictures/xfsettingsd.log" 2>&1 &
    take() { import -window root "$1"; }
    ;;
  gnome)
    export XDG_CURRENT_DESKTOP=GNOME
    gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
    gsettings set org.gnome.mutter experimental-features "['scale-monitor-framebuffer']"
    gsettings set org.gnome.desktop.background picture-uri ''
    gsettings set org.gnome.desktop.background primary-color '#c04080'
    gnome-shell --headless --wayland --no-x11 --unsafe-mode --virtual-monitor "$size" --wayland-display "$WAYLAND_DISPLAY" > "$pictures/gnome.log" 2>&1 &
    shell() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method "org.gnome.Shell.$1" "$2"; }
    take() { gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot --method org.gnome.Shell.Screenshot.Screenshot true false "$1"; }
    ;;
  kde)
    export XDG_CURRENT_DESKTOP=KDE KDE_FULL_SESSION=true KDE_SESSION_VERSION=6
    # KWin of Ubuntu 26.04 goes down without a word when it looks for the look of its own desktop.
    env -u XDG_CURRENT_DESKTOP -u KDE_FULL_SESSION kwin_wayland --x11-display "$SCREEN_OF_KDE" --no-lockscreen --scale "$scale" --width "${size%x*}" --height "${size#*x}" --socket "$WAYLAND_DISPLAY" > "$pictures/kde.log" 2>&1 &
    take() { DISPLAY=$SCREEN_OF_KDE import -window root "$1"; }
    ;;
  *) echo "No such desktop: $desktop" >&2; exit 2 ;;
esac

if [ "$desktop" = xfce ]; then sleep 2; else
  for _ in $(seq 60); do [ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ] && break; sleep 0.5; done
  [ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ] || { echo "$desktop did not start:"; tail -40 "$pictures/$desktop.log"; exit 3; }
fi
# GNOME begins with a view of all windows, where none is as large as it is.
if [ "$desktop" = gnome ]; then
  sleep 4; shell Eval 'Main.overview.hide()'
  [ "$scale" = 1 ] || python3 "$(dirname "$0")/gnome-scale.py" "$scale"
fi
if [ "$desktop" = kde ]; then swaybg -c '#c04080' 2> /dev/null & fi

(for i in $(seq 6); do sleep 15; take "$pictures/$desktop-$i.png"; done) > "$pictures/$desktop-pictures.log" 2>&1 &
"$@"
