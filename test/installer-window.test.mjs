import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { builtInstaller, contents, fileVersion, fillIn, nsisArgs, pictures, senders } from '../scripts/installer-window.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const PROGRAM = read('engine/installer/window.nsi'), PAGE = read('engine/installer/page/index.html');
const SCRIPT = read('engine/installer/page/window.js'), STYLE = read('engine/installer/page/window.css');
const folder = name => mkdtempSync(join(tmpdir(), `vitre-${name}-`));

test('the page gets its pictures, and nothing it asks for is missing', () => {
  const page = fillIn(PAGE, pictures());
  assert.doesNotMatch(page, /\{\{/);
  assert.equal(page.match(/<svg /g).length, 3, 'the folder, and the cat twice');
  assert.throws(() => fillIn('{{dog}}', pictures()), /asks for dog/);
});

test('the page loads nothing from outside its own folder', () => {
  const files = new Set([...readdirSync(new URL('../engine/installer/page', import.meta.url)), 'vitre.png']);
  for (const [, path] of PAGE.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(files.has(path), path);
  for (const text of [PAGE, SCRIPT, STYLE]) assert.doesNotMatch(text, /https?:|url\(/);
});

test('the page and the program know the same functions', () => {
  const given = [...PROGRAM.matchAll(/insertmacro GivePage (\w+)/g)].map(m => m[1]).sort();
  assert.deepEqual([...new Set([...SCRIPT.matchAll(/external\.(\w+)\(/g)].map(m => m[1]))].sort(), given);
  for (const name of given) assert.match(PROGRAM, new RegExp(`^Function ${name}\\r?$`, 'm'));
});

test('every reason the program gives not to begin has words in the window', () => {
  const words = /var WRONG = \{([^}]|\{drive\})+\};/.exec(SCRIPT)[0];
  const reasons = [...PROGRAM.matchAll(/StrCpy \$(?:Problem|R0) "([a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(reasons.sort(), ['path', 'restart', 'room', 'running', 'unpacking']);
  for (const reason of reasons) assert.match(words, new RegExp(`\\b${reason}: '`));
});

// It takes its own choice for anything but true and false: an administrator is asked, and Vitre is
// pinned to the taskbar.
test('Mozilla\'s installer is given the words it knows', () => {
  const given = Object.fromEntries([...PROGRAM.matchAll(/WriteINIStr \$R5 "Install" "(\w+)" "([^"]+)"/g)].map(m => [m[1], m[2]]));
  assert.deepEqual(given, {
    InstallDirectoryPath: '$Folder', DesktopShortcut: '$DesktopIcon', StartMenuShortcut: '$StartIcon',
    PrivateBrowsingShortcut: '$StartIcon', TaskbarShortcut: 'false', MaintenanceService: 'false',
  });
  assert.match(SCRIPT, /external\.install\(icons\[0\]\.checked \+ ',' \+ icons\[1\]\.checked\)/);
});

test('an installer that sends something is not packed (issue #349)', () => {
  const nsis = folder('nsis'), write = (name, text) => writeFileSync(join(nsis, name), text);
  write('installer.nsi', 'Function a\n  nsJSON::Set /tree ping /end\n  ; HttpPostFile::Post is not used\nFunctionEnd\n');
  write('stub.nsi', '  InetBgDL::Get "$0"\n');
  assert.deepEqual(senders(nsis), []);
  write('telemetry.nsh', 'Function b\n  nsJSON::Set /http ping\n');
  write('uninstaller.nsi', '  HttpPostFile::Post $6 "a" $5\n');
  assert.deepEqual(senders(nsis), ['telemetry.nsh:2', 'uninstaller.nsi:1']);
});

test('the patch takes out both reports', () => {
  const patch = read('engine/patches/0021-installer-tells-nobody.patch').split(/\r?\n/);
  assert.deepEqual(patch.filter(line => /^-.*(\/http|HttpPostFile)/.test(line)).map(line => line.slice(1).trim().split(' ')[0]), ['nsJSON::Set', 'HttpPostFile::Post']);
  assert.ok(!patch.some(line => /^\+.*::/.test(line)));
});

test('the installer of the build is found, with its version and where the window goes', () => {
  const dist = folder('built'), write = (path, text) => { mkdirSync(join(dist, path, '..'), { recursive: true }); writeFileSync(join(dist, path), text); };
  assert.throws(() => builtInstaller(dist), /installer step first/);
  write('install/sea/vitre-153.9.0.en-US.win64.installer.exe', '');
  write('bin/application.ini', '[App]\nVersion=153.9.0\n');
  write('bin/browser/defaults/preferences/firefox.js', 'pref("vitre.revision", "2");\n');
  assert.deepEqual(builtInstaller(dist), {
    payload: join(dist, 'install', 'sea', 'vitre-153.9.0.en-US.win64.installer.exe'),
    packaged: join(dist, 'vitre'),
    version: '153.9.0-2',
    out: join(dist, 'install', 'vitre-153.9.0.en-US.win64.setup.exe'),
  });
});

test('Windows gets a version of four numbers', () => {
  assert.deepEqual(['153.9.0', '153.9.0-2', '154.0'].map(fileVersion), ['153.9.0.0', '153.9.0.2', '154.0.0.0']);
});

test('what will be copied is counted, in every folder', () => {
  const dir = folder('count');
  mkdirSync(join(dir, 'browser'));
  writeFileSync(join(dir, 'vitre.exe'), 'x'.repeat(1500));
  writeFileSync(join(dir, 'browser', 'omni.ja'), 'x'.repeat(100));
  assert.deepEqual(contents(dir), { count: 2, kilobytes: 2 });
});

test('NSIS is told of every value, and that a warning is an error', () => {
  const args = nsisArgs({ OUT: 'C:\\a b\\x.exe', VERSION: '1' });
  assert.ok(args.includes('-WX') && args.includes('-DOUT=C:\\a b\\x.exe') && args.includes('-DVERSION=1'));
  assert.ok(existsSync(args.at(-1)));
});
