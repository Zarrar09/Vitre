// Closing all of Vitre from within, as its menu does: pages with something unsaved are asked first.

// Whether everything may close. Firefox asks the user where it has to.
export function mayQuit(win) {
  const { Cc, Ci, Services } = win;
  const stays = Cc['@mozilla.org/supports-PRBool;1'].createInstance(Ci.nsISupportsPRBool);
  Services.obs.notifyObservers(stays, 'quit-application-requested');
  return !stays.data;
}

export const quit = win => win.Services.startup.quit(win.Ci.nsIAppStartup.eAttemptQuit);
