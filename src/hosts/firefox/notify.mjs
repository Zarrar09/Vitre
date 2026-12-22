import { LOGO } from './icons.mjs';

// A system notification, the way Firefox shows one for a finished download (issue #105).
export function firefoxNotify(win, { title, body }) {
  try {
    const Ci = win.Ci ?? win.Components.interfaces;
    const Cc = win.Cc ?? win.Components.classes;
    const alert = Cc['@mozilla.org/alert-notification;1'].createInstance(Ci.nsIAlertNotification);
    alert.init('vitre-notch', LOGO, title, body);
    Cc['@mozilla.org/alerts-service;1'].getService(Ci.nsIAlertsService).showAlert(alert);
    return true;
  } catch { return false; }
}
