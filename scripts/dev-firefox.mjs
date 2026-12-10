// Runs Vitre inside a stock Firefox ESR install, without building Firefox.
//
//   npm run firefox:dev -- --firefox "C:/path/to/firefox"     install the loader and launch
//   npm run firefox:dev -- --firefox <dir> --remove           remove the loader again
//
// The Firefox folder can also come from the VITRE_FIREFOX environment variable.
// Use a portable or separately extracted Firefox ESR: the loader writes two files into
// its install folder, which needs write access there.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { ROOT, ENGINE } from './engine-lib.mjs';

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
const firefoxDir = opt('--firefox') ?? process.env.VITRE_FIREFOX;
const profile = opt('--profile') ?? join(ROOT, '.vitre-profile');

if (!firefoxDir) {
  console.error('Pass --firefox <Firefox ESR install folder> or set VITRE_FIREFOX.');
  process.exit(1);
}

// On macOS the install folder is Firefox.app/Contents/Resources and the binary lives in MacOS.
const exe = ['firefox.exe', 'firefox', '../MacOS/firefox'].map(f => join(firefoxDir, f)).find(existsSync);
const prefDir = join(firefoxDir, 'defaults', 'pref');

if (args.includes('--remove')) {
  rmSync(join(firefoxDir, 'config.js'), { force: true });
  rmSync(join(prefDir, 'config-prefs.js'), { force: true });
  console.log('Vitre dev loader removed. Firefox is stock again.');
  process.exit(0);
}

if (!exe) {
  console.error(`No Firefox binary found in ${firefoxDir}`);
  process.exit(1);
}

mkdirSync(prefDir, { recursive: true });
copyFileSync(join(ENGINE, 'dev', 'config.js'), join(firefoxDir, 'config.js'));
copyFileSync(join(ENGINE, 'dev', 'config-prefs.js'), join(prefDir, 'config-prefs.js'));

// Profile: Vitre prefs as user prefs, and a chrome manifest pointing at the working tree.
const chromeDir = join(profile, 'chrome', 'vitre');
mkdirSync(chromeDir, { recursive: true });
const srcUrl = pathToFileURL(join(ROOT, 'src')).href + '/';
writeFileSync(join(chromeDir, 'chrome.manifest'), `content vitre ${srcUrl}\n`);
const prefs = readFileSync(join(ENGINE, 'prefs', 'vitre.js'), 'utf8').replace(/^pref\(/gm, 'user_pref(');
writeFileSync(join(profile, 'user.js'), `${prefs}\n// Dev loader: no startup cache so edits show up on restart.\nuser_pref("browser.startup.homepage_override.mstone", "ignore");\nuser_pref("nglayout.debug.disable_xul_cache", true);\n`);

console.log(`Launching ${exe} with profile ${profile}`);
const child = spawn(exe, ['-profile', profile, '-no-remote', '-purgecaches'], { stdio: 'inherit' });
child.on('exit', code => process.exit(code ?? 0));
