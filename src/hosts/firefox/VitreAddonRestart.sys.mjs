// Restarts an add-on in such a way that Vitre can be closed meanwhile. Firefox waits at its end for an
// add-on that is just starting, and one that starts while Firefox ends never gets there: Vitre would
// stay behind without a window, and could not be opened again (issue #402). So the end comes after the
// restart, a moment later. A module of its own, because it has to outlive the window that asked.

const PATIENCE = 10000;   // An add-on that takes longer than this no longer holds anything up.

export async function restartAddon(addon) {
  const { startup, obs } = Services;
  let ending = null;
  const end = {
    observe(stays, _, how) {
      // The last window may close: the application outlives it until this is done.
      if (how === 'lastwindow' || stays.QueryInterface(Ci.nsISupportsPRBool).data) return;
      stays.data = true;
      ending = { how };
    },
  };
  startup.enterLastWindowClosingSurvivalArea();
  obs.addObserver(end, 'quit-application-requested');
  try {
    await Promise.race([addon.reload(), new Promise(done => ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs').setTimeout(done, PATIENCE))]);
  } finally {
    obs.removeObserver(end, 'quit-application-requested');
    startup.exitLastWindowClosingSurvivalArea();
    if (ending) quit(ending.how);
  }
}

// What was asked for meanwhile, from the start: pages with something unsaved have a say as well.
function quit(how) {
  const stays = Cc['@mozilla.org/supports-PRBool;1'].createInstance(Ci.nsISupportsPRBool);
  Services.obs.notifyObservers(stays, 'quit-application-requested', how);
  if (!stays.data) Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit | (how === 'restart' ? Ci.nsIAppStartup.eRestart : 0));
}
