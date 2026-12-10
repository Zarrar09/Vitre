// Runs Vitre inside a stock Firefox ESR install, without building Firefox.
//
//   npm run firefox:dev -- --firefox "C:/path/to/firefox"     install the loader and launch
//   npm run firefox:dev -- --firefox <dir> --remove           remove the loader again
//
// The Firefox folder can also come from the VITRE_FIREFOX environment variable.
// Use a portable or separately extracted Firefox ESR: the loader writes two files into
// its install folder, which needs write access there. The UI is copied into the profile
// on every launch, so run this again after editing src/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT } from './engine-lib.mjs';
import { firefoxBinary, installLoader, removeLoader, installUi, vitreUserPrefs, launchArgs } from './dev-profile.mjs';

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
const firefoxDir = opt('--firefox') ?? process.env.VITRE_FIREFOX;
const profile = opt('--profile') ?? join(ROOT, '.vitre-profile');

if (!firefoxDir) {
  console.error('Pass --firefox <Firefox ESR install folder> or set VITRE_FIREFOX.');
  process.exit(1);
}

if (args.includes('--remove')) {
  removeLoader(firefoxDir);
  console.log('Vitre dev loader removed. Firefox is stock again.');
  process.exit(0);
}

const exe = firefoxBinary(firefoxDir);
if (!exe) {
  console.error(`No Firefox binary found in ${firefoxDir}`);
  process.exit(1);
}

installLoader(firefoxDir);
mkdirSync(profile, { recursive: true });
installUi(profile);
writeFileSync(join(profile, 'user.js'), `${vitreUserPrefs()}
// Dev loader: no startup cache so edits show up on restart.
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("nglayout.debug.disable_xul_cache", true);
// Show chrome errors in the browser console (Ctrl+Shift+J).
user_pref("devtools.chrome.enabled", true);
user_pref("devtools.browserconsole.contentMessages", true);
`);

console.log(`Launching ${exe} with profile ${profile}`);
const child = spawn(exe, launchArgs(profile, ['-purgecaches', ...args.filter(a => a.startsWith('http'))]), { stdio: 'inherit' });
child.on('exit', code => process.exit(code ?? 0));
