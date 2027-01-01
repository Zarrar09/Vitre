// Closing all of Vitre from within, as its menu does: pages with something unsaved are asked first.

// Whether everything may close. Firefox asks the user where it has to.
export function mayQuit(win) {
  const { Cc, Ci, Services } = win;
  const stays = Cc['@mozilla.org/supports-PRBool;1'].createInstance(Ci.nsISupportsPRBool);
  Services.obs.notifyObservers(stays, 'quit-application-requested');
  return !stays.data;
}

// again: and opens it again, with the same tabs.
export const quit = (win, { again = false } = {}) => {
  const { eAttemptQuit, eRestart } = win.Ci.nsIAppStartup;
  win.Services.startup.quit(eAttemptQuit | (again ? eRestart : 0));
};
