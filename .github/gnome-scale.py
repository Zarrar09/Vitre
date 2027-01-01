# Has GNOME draw everything larger on its only screen, as its settings do.   python3 gnome-scale.py 1.25
import sys
from gi.repository import Gio, GLib

wanted = float(sys.argv[1])
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
name, path = 'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig'
ask = lambda method, args=None: bus.call_sync(name, path, name, method, args, None, Gio.DBusCallFlags.NONE, -1, None).unpack()
serial, monitors, _, _ = ask('GetCurrentState')
(connector, *_), modes, _ = monitors[0]
mode = next(m for m in modes if m[6].get('is-current'))
scale = min(mode[5], key=lambda s: abs(s - wanted))
ask('ApplyMonitorsConfig', GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', (serial, 1, [(0, 0, scale, 0, True, [(connector, mode[0], {})])], {})))
print('scale', scale)
