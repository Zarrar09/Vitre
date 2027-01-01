// Helpers shared by the dev loader and the memory benchmark: installing the autoconfig
// loader into a Firefox folder, preparing a profile, and finding the Firefox binary.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { ROOT, ENGINE } from './engine-lib.mjs';
import { pageOverrides } from './page-overrides.mjs';

// On macOS the folder is Firefox.app/Contents/Resources and the binary lives in MacOS.
// A Vitre build names its binary vitre.
export function firefoxBinary(dir) {
  return ['firefox.exe', 'firefox', '../MacOS/firefox', 'vitre.exe', 'vitre'].map(f => join(dir, f)).find(existsSync) ?? null;
}

// Writes config.js and its pref file into the Firefox folder. The loader does nothing for a
// profile without chrome/vitre/chrome.manifest, so other profiles stay stock.
export function installLoader(firefoxDir) {
  const prefDir = join(firefoxDir, 'defaults', 'pref');
  mkdirSync(prefDir, { recursive: true });
  copyFileSync(join(ENGINE, 'dev', 'config.js'), join(firefoxDir, 'config.js'));
  copyFileSync(join(ENGINE, 'dev', 'config-prefs.js'), join(prefDir, 'config-prefs.js'));
}

export function removeLoader(firefoxDir) {
  rmSync(join(firefoxDir, 'config.js'), { force: true });
  rmSync(join(firefoxDir, 'defaults', 'pref', 'config-prefs.js'), { force: true });
}

// Vitre's engine prefs as user prefs, for a profile used with stock Firefox. A user's own value
// goes over what Firefox sets by itself, so there is nothing to lock.
export function vitreUserPrefs() {
  return readFileSync(join(ENGINE, 'prefs', 'vitre.js'), 'utf8').replace(/^pref\((.*?)(?:, locked)?\);/gm, 'user_pref($1);');
}

// Copies the UI into <profile>/chrome/vitre/src and maps chrome://vitre/ to it.
//
// The copy matters: web content runs in sandboxed processes that may only read a few
// places, and the profile's chrome folder is one of them (for userContent.css). The
// pointer actor's content module is loaded there, so pointing chrome://vitre/ at the
// working tree would work in the browser window but fail inside every web page.
export function installUi(profile) {
  const dir = join(profile, 'chrome', 'vitre');
  rmSync(join(dir, 'src'), { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(join(ROOT, 'src'), join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'chrome.manifest'), `${pageOverrides('src/').join('\n')}\n`);
  return dir;
}

// Base prefs for a scripted run: no first run pages, default browser checks or prompts.
export const QUIET_PREFS = [
  'user_pref("browser.aboutwelcome.enabled", false);',
  'user_pref("browser.startup.homepage_override.mstone", "ignore");',
  'user_pref("startup.homepage_welcome_url", "");',
  'user_pref("startup.homepage_welcome_url.additional", "");',
  'user_pref("datareporting.policy.firstRunURL", "");',
  'user_pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);',
  'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("browser.tabs.warnOnClose", false);',
  // Nor Vitre's own welcome (issue #205).
  'user_pref("vitre.state.welcomed", "true");',
  // Nor what the system of the test machine does to the sandbox.
  'user_pref("vitre.state.sandboxSaid", "true");',
  // No release check from test and benchmark profiles.
  'user_pref("vitre.updates.check", "false");',
].join('\n');

// Arguments that keep the launched process alive for as long as the browser runs. On
// Windows, firefox.exe is a launcher that starts the real browser and exits, unless told
// to wait; without this the process tree cannot be found or closed.
// extra begins with the pages to open, if any. Firefox leaves out whatever follows an option that
// it does not know, and it does not know the launcher's, so that one comes last.
export function launchArgs(profile, extra = []) {
  return ['-profile', profile, '-no-remote', ...extra, ...(process.platform === 'win32' ? ['-wait-for-browser'] : [])];
}

// Starts the browser for a script. A build leaves the file browser/.purgecaches: the first
// start after it renews the stored copy of the interface in its own profile and removes the
// file, and every other profile would keep an older interface (issue #292). So while a script's
// browser runs the file is put back, for the profile people really use.
export function startBrowser(exe, args, options) {
  const marker = join(dirname(exe), 'browser', '.purgecaches');
  const rebuilt = existsSync(marker);
  const child = spawn(exe, args, options);
  if (rebuilt) {
    const putBack = () => { if (!existsSync(marker)) writeFileSync(marker, ''); };
    const watch = setInterval(putBack, 500).unref();
    child.once('exit', () => { clearInterval(watch); putBack(); });
  }
  return child;
}
