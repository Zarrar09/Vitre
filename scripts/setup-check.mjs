// Goes through Vitre's setup as people do, on a Windows that is nobody's: it installs for the whole computer,
// starts Vitre on the profile of whoever runs it, and takes it away again.
//
//   node scripts/setup-check.mjs <folder for pictures> <new Vitre-setup.exe> <older Vitre-setup.exe>...
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { BROWSER_ENV, check, connect, result, until, update } from './update-check-lib.mjs';
import { Setup } from './setup/hand.mjs';
import { FILES } from '../src/core/updates.mjs';

if (!process.env.CI) { console.error('This installs and removes Vitre. Set CI=1 if that is meant.'); process.exit(2); }

const [pictures, newer, ...olders] = process.argv.slice(2).map(path => resolve(path));
const FOLDER = join(process.env.ProgramFiles, 'Vitre'), PROGRAM = join(FOLDER, 'vitre.exe'), INI = join(FOLDER, 'application.ini'), env = { ...process.env, ...BROWSER_ENV };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// In quotes of its own, as PowerShell reads it.
const powershell = script => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();
const buildOf = () => /^BuildID=(\d+)/m.exec(readFileSync(INI, 'utf8'))?.[1];

// What Windows knows about Vitre: its list of apps, who made the program, and where the shortcuts lead.
function known() {
  return JSON.parse(powershell(`
    $apps = @(Get-ItemProperty 'HKLM:/Software/Microsoft/Windows/CurrentVersion/Uninstall/*', 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Vitre*' } | ForEach-Object { '{0} {1} by {2}' -f $_.DisplayName, $_.DisplayVersion, $_.Publisher })
    $shell = New-Object -ComObject WScript.Shell
    $links = @(Get-ChildItem "$env:PUBLIC/Desktop", "$env:USERPROFILE/Desktop", "$env:ProgramData/Microsoft/Windows/Start Menu/Programs", "$env:APPDATA/Microsoft/Windows/Start Menu/Programs" -Filter 'Vitre*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object { @{ name = $_.FullName; to = $shell.CreateShortcut($_.FullName).TargetPath } })
    $made = if (Test-Path '${PROGRAM}') { (Get-Item '${PROGRAM}').VersionInfo.CompanyName } else { '' }
    ConvertTo-Json -Compress -Depth 4 @{ apps = $apps; links = $links; made = $made }`));
}

// That there is none to stop is an error to PowerShell.
const stop = () => powershell('Get-Process vitre -ErrorAction SilentlyContinue | Stop-Process -Force; exit 0');

async function closed() {
  for (let i = 0; i < 60; i++) {
    if (powershell(`@(Get-Process vitre -ErrorAction SilentlyContinue).Count`) === '0') return true;
    await sleep(500);
  }
  return false;
}

// Opens Vitre as it is installed, asks it something and closes it.
async function inVitre(script) {
  spawn(PROGRAM, [], { env, stdio: 'ignore' });
  const client = await connect();
  try { return await client.run(script, { timeout: 60000 }); } finally {
    client.run('Services.startup.quit(Ci.nsIAppStartup.eForceQuit)').catch(() => {});
    await closed();
    await client.close().catch(() => {});
  }
}
const KEEP = `await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://kept.example/', title: 'kept' }); return PathUtils.profileDir;`;
const KEPT = `return { profile: PathUtils.profileDir, title: (await PlacesUtils.bookmarks.search('kept'))[0]?.title ?? null, version: Services.prefs.getStringPref('vitre.version', '') };`;

const silently = file => execFileSync(file, ['/S', `/InstallDirectoryPath=${FOLDER}`], { stdio: 'ignore' });
function remove() {
  if (!existsSync(FOLDER)) return;
  execFileSync(join(FOLDER, 'uninstall', 'helper.exe'), ['/S'], { stdio: 'ignore' });
}

// Goes on with the next one whatever happens in this one.
async function part(name, fn) {
  console.log(`\n${name}`);
  let setup = null;
  const open = async (file, args) => setup = await Setup.open(file, join(pictures, name.toLowerCase().replace(/[^a-z0-9]+/g, '-')), args);
  try { await fn(open); } catch (e) {
    check(`${name}: comes to its end`, false, e.message);
    await setup?.picture('stuck').catch(() => {});
  } finally {
    await setup?.close();
    // One that is still open has the profile, and the next part could not start its own.
    stop();
    await closed();
  }
}

// Presses a button and watches the files come, until it is over.
async function installs(setup, button) {
  const said = new Set();
  await setup.press(button);
  let counted = false;
  const end = await setup.until(seen => {
    if (seen.stage === 'work') { said.add(seen.doing.replace(/\d+/g, 'n')); counted ||= / [1-9]\d* of \d/.test(seen.doing); }
    return seen.stage === 'done' || seen.stage === 'failed';
  }, 180000);
  await setup.picture(end.stage);
  return { end, said: [...said], counted };
}

mkdirSync(pictures, { recursive: true });

for (const [i, older] of olders.entries()) {
  let profile = '', before = '';
  await part(`An older Vitre, ${i + 1}`, async open => {
    silently(older);
    await until(() => existsSync(INI), 60000);
    before = buildOf();
    profile = await inVitre(KEEP);
    const setup = await open(newer), seen = await setup.seen();
    await setup.picture('found');
    check('The window finds the older one where it is', seen.there === 'older' && seen.folder.toLowerCase() === FOLDER.toLowerCase(), `${seen.folder}, ${seen.title}`);
    const { end, said, counted } = await installs(setup, 'main');
    check('It counts the files and looks at every one', end.stage === 'done' && counted && said.includes('Looking at every file'), `${end.title}, ${end.subtitle} (${said.join('; ')})`);
    check('The new one is in its place', buildOf() > before, `${before} to ${buildOf()}`);
  });
  await part(`What was in the older one, ${i + 1}`, async () => {
    const now = await inVitre(KEPT), windows = known();
    check('The new one opens the same profile', now.profile === profile && now.title === 'kept', JSON.stringify(now));
    check('Windows lists it once, by its version and name', windows.apps.length === 1 && windows.apps[0] === `Vitre ${now.version} by Vitre`, windows.apps.join(', '));
    check('Windows says who made the program', windows.made === 'Vitre', windows.made);
    check('Every shortcut leads to it', windows.links.length > 0 && windows.links.every(link => link.to.toLowerCase().startsWith(`${FOLDER}\\`.toLowerCase())), windows.links.map(link => `${basename(link.name)} to ${link.to}`).join(', '));
  });
  if (i < olders.length - 1) { remove(); await until(() => !existsSync(PROGRAM), 60000); }
}

await part('The same Vitre', async open => {
  const setup = await open(newer), seen = await setup.seen();
  await setup.picture('found');
  check('The window says that it is there, and offers to open it', seen.there === 'same' && seen.main === 'Open Vitre' && seen.other === 'Install it again', `${seen.title}: ${seen.main}, ${seen.other}`);
  const { end } = await installs(setup, 'other');
  check('It installs it again when that is asked for', end.stage === 'done', `${end.title}, ${end.subtitle}`);
  await setup.press('main');
  const opens = await until(() => powershell(`@(Get-Process vitre -ErrorAction SilentlyContinue | Where-Object Path -eq '${PROGRAM}').Count`) !== '0', 20000);
  check('Its last button opens Vitre', opens);
  await sleep(4000);
});

await part('The same Vitre, in use', async open => {
  spawn(PROGRAM, [], { env, stdio: 'ignore' });
  const client = await connect(), setup = await open(newer), seen = await setup.seen();
  check('It is not taken for a broken one', seen.there === 'same', `${seen.title}: ${seen.main}`);
  await client.close();
});

await part('A newer Vitre', async open => {
  const was = readFileSync(INI, 'utf8');
  writeFileSync(INI, was.replace(/^BuildID=\d+/m, 'BuildID=20991231235959'));
  try {
    const setup = await open(newer), seen = await setup.seen();
    await setup.picture('found');
    check('The window leaves it alone', seen.there === 'newer' && seen.main === 'Open Vitre' && seen.other === null, `${seen.title}: ${seen.subtitle}`);
  } finally { writeFileSync(INI, was); }
});

await part('A file that gets lost on the way', async open => {
  const setup = await open(newer);
  // As a virus scanner would take one away, right after it came.
  const taking = setInterval(() => { try { rmSync(join(FOLDER, 'platform.ini')); } catch { /* not there yet, or in use */ } }, 5);
  try {
    const { end } = await installs(setup, 'other');
    check('The window does not say that it is done', end.stage === 'failed', `${end.title}, ${end.subtitle}`);
  } finally { clearInterval(taking); }
  await setup.press('main');                          // back to choosing
  const again = await setup.until(seen => seen.stage === 'choose', 5000);
  await setup.picture('again');
  check('It offers a repair, and not to open what is broken', again.there === 'broken' && again.main === 'Repair' && again.other === null, `${again.title}: ${again.main}, ${again.other}`);
  const { end } = await installs(setup, 'main');
  check('Once more, and everything is there', end.stage === 'done' && existsSync(join(FOLDER, 'platform.ini')), `${end.title}, ${end.subtitle}`);
});

await part('A Vitre that lost a file', async open => {
  rmSync(join(FOLDER, 'dependentlibs.list'));
  const setup = await open(newer), seen = await setup.seen();
  await setup.picture('found');
  check('The window sees it, and offers a repair', seen.there === 'broken' && seen.main === 'Repair', `${seen.title}: ${seen.main}`);
  const { end } = await installs(setup, 'main');
  check('The file is back', end.stage === 'done' && existsSync(join(FOLDER, 'dependentlibs.list')), `${end.title}, ${end.subtitle}`);
});

await part('The button Update', async () => {
  remove();
  await until(() => !existsSync(PROGRAM), 60000);
  silently(olders.at(-1));
  await until(() => existsSync(INI), 60000);
  const before = buildOf(), { old } = await update({ program: PROGRAM, env, file: newer, name: FILES.win, into: process.env.USERPROFILE.slice(0, 9) });
  check('The older one can do it by itself', !!old?.byItself, old?.folder);
  check('The new one is in its place', buildOf() > before, `${before} to ${buildOf()}`);
});

await part('Taking it away', async () => {
  await closed();
  remove();
  await until(() => !existsSync(PROGRAM), 60000);
  // What takes it away goes on for a moment after that.
  let windows = known();
  for (let i = 0; i < 15 && (windows.apps.length || windows.links.length); i++) { await sleep(2000); windows = known(); }
  check('Nothing of it is left', !existsSync(PROGRAM) && !windows.apps.length && !windows.links.length, JSON.stringify(windows));
  check('The profile stays', existsSync(join(homedir(), 'AppData', 'Roaming', 'Mozilla', 'Vitre', 'profiles.ini')));
});
process.exit(result());
