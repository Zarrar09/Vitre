// Makes the package for Ubuntu, Mint and Debian (issue #435) out of the archive of a build for Linux.
// Runs on Linux, with the tools of Debian (release.yml does it on GitHub).
//
//   node scripts/package-deb.mjs <vitre-….tar.xz> <package.deb> [--as <version>]
//
// What the package has besides the browser is in engine/debian. --as gives it another version than the
// build's, to check what an update does.
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT } from './engine-lib.mjs';
import { builtVersion } from './release.mjs';
import { menuEntry } from '../src/core/menu-entry.mjs';
import { ABOUT, ID } from '../src/hosts/firefox/menu-entry.mjs';

const PARTS = join(ROOT, 'engine', 'debian'), HOME = `/opt/${ID}`, ICONS = [16, 32, 48, 64, 128];
const SCRIPTS = ['postinst', 'prerm', 'postrm'];

// Fills in what a template has in {{ }}.
export function filled(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`Nothing to put in for ${name}`);
    return values[name];
  });
}

export const entryOf = build => menuEntry({ id: ID, name: 'Vitre', about: ABOUT, program: `${HOME}/${ID}`, icon: ID, build });

// In units of 1024 bytes, as Debian counts.
const sizeOf = at => statSync(at).isDirectory() ? readdirSync(at).reduce((sum, name) => sum + sizeOf(join(at, name)), 4) : Math.ceil(statSync(at).size / 1024);

// Firefox orders this archive for a fast start, which unzip warns about with an exit code of 1 or 2.
function prefsIn(browser) {
  const r = spawnSync('unzip', ['-p', join(browser, 'browser', 'omni.ja'), 'defaults/preferences/firefox.js'], { encoding: 'utf8', maxBuffer: 2 ** 26 });
  if (r.status > 2 || !r.stdout) throw new Error(`No default preferences in this build: ${r.stderr}`);
  return r.stdout;
}

function main() {
  const { values, positionals: [archive, out] } = parseArgs({ allowPositionals: true, options: { as: { type: 'string' } } });
  if (!archive || !out) throw new Error('Usage: node scripts/package-deb.mjs <vitre-….tar.xz> <package.deb> [--as <version>]');
  const root = mkdtempSync(join(tmpdir(), 'vitre-deb-')), browser = join(root, HOME), part = name => join(PARTS, name);
  const put = (at, text, mode = 0o644) => { const path = join(root, at); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); chmodSync(path, mode); };
  try {
    mkdirSync(browser, { recursive: true });
    execFileSync('tar', ['-xf', archive, '-C', browser, '--strip-components=1']);
    const ini = readFileSync(join(browser, 'application.ini'), 'utf8'), version = values.as ?? builtVersion(ini, prefsIn(browser));
    for (const name of ['removed-files', 'precomplete']) rmSync(join(browser, name), { force: true });   // for Mozilla's updater

    put(`${HOME}/install-update`, readFileSync(part('install-update')), 0o755);
    put(`usr/share/${ID}/apparmor`, readFileSync(part('apparmor')));
    put(`usr/share/doc/${ID}/copyright`, readFileSync(part('copyright')));
    put('usr/share/polkit-1/actions/io.github.zarrar09.vitre.policy', readFileSync(part('io.github.zarrar09.vitre.policy')));
    put(`usr/share/applications/${ID}.desktop`, entryOf(/^BuildID=(\d+)$/m.exec(ini)[1]));
    for (const size of ICONS) {
      const at = join(root, `usr/share/icons/hicolor/${size}x${size}/apps/${ID}.png`);
      mkdirSync(dirname(at), { recursive: true });
      cpSync(join(browser, 'browser', 'chrome', 'icons', 'default', `default${size}.png`), at);
    }
    mkdirSync(join(root, 'usr/bin'), { recursive: true });
    symlinkSync(`${HOME}/${ID}`, join(root, 'usr/bin', ID));

    put('DEBIAN/control', filled(readFileSync(part('control'), 'utf8'), { version, size: sizeOf(join(root, 'opt')) + sizeOf(join(root, 'usr', 'share')) }));
    for (const name of SCRIPTS) put(`DEBIAN/${name}`, readFileSync(part(name)), 0o755);
    execFileSync('chmod', ['-R', 'go=rX', root]);   // the folder a program makes for itself is for nobody else
    execFileSync('dpkg-deb', ['--root-owner-group', '-Zxz', '--build', root, resolve(out)], { stdio: 'inherit' });
    console.log(`Vitre ${version} in ${out}, ${(statSync(out).size / 1e6).toFixed(1)} MB`);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { main(); } catch (e) { console.error(e.message); process.exit(1); }
}
