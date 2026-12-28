// The window that asks which profile to open, in place of Firefox's about:profilemanager (issue #285).
// Firefox opens it before there is any browser, and starts anew with the profile it is told. With the
// browser running it is a page like any other, and opens the window of the one that is chosen.

import { MemoryPrefs } from '../../../core/host.mjs';
import { dress, loadStyles } from '../../../dress.mjs';
import { ProfileChooser } from '../../../ui/profile-chooser.mjs';
import { windowButtons } from '../../../ui/window-buttons.mjs';
import { FirefoxFiles } from '../files.mjs';
import { FirefoxProfiles } from '../profiles.mjs';

const STYLES = ['ui/glass.css', 'ui/settings.css', 'ui/pet.css', 'ui/picture-picker.css', 'ui/profiles.css', 'ui/profile-chooser.css', 'ui/contrast.css'];
const win = window, root = document.body;
const asked = win.arguments?.[0] instanceof Ci.nsIDialogParamBlock ? win.arguments[0] : null;
const { SelectableProfileService } = ChromeUtils.importESModule('resource:///modules/profiles/SelectableProfileService.sys.mjs');

// The answer Firefox waits for (nsAppRunner.cpp): what to do, whether it is offline, how many more words
// there are for the command line, and the two folders of the profile.
async function answer(profile) {
  asked.SetInt(0, Ci.nsIToolkitProfileService.launchWithProfile);
  asked.SetInt(1, 0);
  asked.SetInt(2, 0);
  asked.objects.insertElementAt(await profile.rootDir, 0);
  asked.objects.insertElementAt(await profile.localDir, 1);
  await SelectableProfileService.uninit();
}

async function open(profile) {
  if (asked) await answer(profile); else SelectableProfileService.launchInstance(profile, []);
  win.close();
}

// No profile is in use yet, so there are no settings to go by but the system's.
const prefs = new MemoryPrefs();
prefs.set('appearance.theme', 'dark');
const { motion } = dress(root, { host: { prefs } });

// The window's own frame has no title bar, as a browser window's has none.
const frame = {
  minimize: () => win.minimize(), close: () => win.close(),
  toggleMaximize: () => (frame.maximized ? win.restore() : win.maximize()),
  get maximized() { return win.windowState === win.STATE_MAXIMIZED; },
  on: (name, fn) => { win.addEventListener('sizemodechange', fn); return () => win.removeEventListener('sizemodechange', fn); },
};

const profiles = new FirefoxProfiles(win, { start: open });
async function begin() {
  const all = await profiles.read();
  if (asked && all.length < 2) {
    // Nothing to choose, as after the others were deleted from outside.
    await profiles.setAsks(false);
    await profiles.open(all[0].id);
    return;
  }
  await loadStyles(document, STYLES);
  await new ProfileChooser({ root, profiles, files: new FirefoxFiles(win), motion, windowButtons: windowButtons(frame).el }).show();
}

begin().catch(e => console.error('Vitre: asking for the profile', e));
win.addEventListener('unload', () => { profiles.dispose(); if (asked) SelectableProfileService.uninit(); }, { once: true });
