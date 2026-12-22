// Bringing things over from another browser. Firefox's own menu opens its settings for that, with
// the wizard over them; Vitre shows the wizard by itself, over whatever is there (issue #205).
// What comes from a Firefox on this computer is in OtherFirefoxMigrator.sys.mjs.

const WIZARD = 'chrome://browser/content/migration/migration-dialog-window.html';

// Settles once the wizard is closed.
export async function importFromBrowser(win) {
  const layer = win.document.getElementById('window-modal-dialog');
  layer.addEventListener('dialogopen', fitWizard);
  try {
    await win.gDialogBox.open(WIZARD, { options: {} });
  } finally {
    layer.removeEventListener('dialogopen', fitWizard);
  }
}

// Each step of the wizard has its own height. It asks its window to follow, which only one that is
// a window of its own does. The name of a profile is as it was written, not in capitals.
function fitWizard({ detail: { dialog } }) {
  const { document, ResizeObserver } = dialog.frameContentWindow, wizard = document.querySelector('migration-wizard');
  if (!wizard) return;
  wizard.openOrClosedShadowRoot.getElementById('profile-name').style.textTransform = 'none';
  new ResizeObserver(() => dialog.resizeVertically()).observe(wizard);
}
