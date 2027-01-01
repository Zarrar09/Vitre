// Installs the package for Ubuntu, Mint and Debian on this computer, updates it the way its button Update
// does, and removes it again. Only for a machine that is nobody's: it changes what is installed.
//
//   node scripts/package-check.mjs <older.deb> <newer.deb>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { check, newHome, result, update } from './update-check-lib.mjs';
import { FILES } from '../src/core/updates.mjs';
import { menuEntry } from '../src/core/menu-entry.mjs';

if (!process.env.CI) { console.error('This installs and removes Vitre. Set CI=1 if that is meant.'); process.exit(2); }

const [older, newer] = process.argv.slice(2, 4).map(path => resolve(path)), PROGRAM = '/opt/vitre/vitre', PROFILE = '/etc/apparmor.d/opt.vitre';
const RULE = '/etc/polkit-1/rules.d/01-vitre-check.rules';
const sudo = (...args) => execFileSync('sudo', args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const says = (program, ...args) => { const r = spawnSync(program, args, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
const versionOf = deb => says('dpkg-deb', '--field', deb, 'Version'), installed = () => says('dpkg-query', '--show', '--showformat=${Version}', 'vitre');
const limits = () => says('sysctl', '-n', 'kernel.apparmor_restrict_unprivileged_userns');

sudo('apt-get', 'install', '--yes', '--quiet', older);
check('The package is installed', installed() === versionOf(older), installed());
check('It opens by its name', says('readlink', '-f', '/usr/bin/vitre') === PROGRAM);
check('Its entry in the app menu is a right one', says('desktop-file-validate', '/usr/share/applications/vitre.desktop') !== null);
check('The system knows its name', sudo('cat', '/sys/kernel/security/apparmor/profiles').includes('opt-vitre'));

// The system would ask for the password, which a machine has nobody for.
const rule = join(process.env.RUNNER_TEMP ?? '/tmp', 'vitre-check.rules');
// The engine that reads it knows no arrow functions.
writeFileSync(rule, "polkit.addRule(function (action) { if (action.id === 'io.github.zarrar09.vitre.update') return polkit.Result.YES; });\n");
sudo('install', '-D', '-m', '644', rule, RULE);
await new Promise(r => setTimeout(r, 2000));
const other = spawnSync('pkexec', [`${dirname(PROGRAM)}/install-update`, newer, '0'.repeat(64)], { encoding: 'utf8' });
check('What is not the package it was told about is refused', other.status === 1 && installed() === versionOf(older), `ended with ${other.status} ${other.stderr.trim()}`);

const { home, env, remove } = newHome(), entry = join(home, 'data', 'applications', 'vitre.desktop'), gone = '/home/nobody/vitre/vitre';
mkdirSync(dirname(entry), { recursive: true });
writeFileSync(entry, menuEntry({ id: 'vitre', name: 'Vitre', about: '', program: gone, icon: '', build: '20260101000000' }));

let found = null;
const { old } = await update({
  program: '/usr/bin/vitre', env, file: newer, name: FILES.deb,
  look: async client => {
    found = await client.run(`return {
      sandbox: Services.sysinfo.getPropertyAsBool('hasUserNamespaces'), guide: vitre.host.missingSandbox, file: vitre.host.release.file,
      made: await vitre.host.startup.makeDefault() };`);
  },
});
check('It can update itself', old?.byItself && found?.file === FILES.deb && old.folder === dirname(PROGRAM), JSON.stringify(found));
check('All of its sandbox is there, with the limits of the system on', found?.sandbox === true && !found.guide && limits() === '1', `limits ${limits()}`);
check('It can be the default browser', found?.made === true);
check('An older entry that leads nowhere is gone', !existsSync(entry));
check('The new version is installed', installed() === versionOf(newer), installed());

sudo('apt-get', 'purge', '--yes', '--quiet', 'vitre');
sudo('rm', RULE);
const left = [dirname(PROGRAM), PROFILE, '/usr/bin/vitre', '/usr/share/vitre', '/usr/share/applications/vitre.desktop', '/usr/share/icons/hicolor/48x48/apps/vitre.png'].filter(existsSync);
check('Nothing is left of it', !left.length, left.join(' '));
check('Its name is forgotten', !sudo('cat', '/sys/kernel/security/apparmor/profiles').includes('opt-vitre'));
check('The profile stays', existsSync(old?.profile ?? '') && readFileSync(join(old.profile, 'prefs.js'), 'utf8').length > 0);
remove();
process.exit(result());
