// Bringing things over from another browser. Firefox's own menu opens its settings for that, with
// the wizard over them; Vitre shows the wizard by itself, over whatever is there (issue #205).

const WIZARD = 'chrome://browser/content/migration/migration-dialog-window.html';

// Settles once the wizard is closed.
export const importFromBrowser = win => win.gDialogBox.open(WIZARD, { options: {} });
