import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildOf, builtInstaller, contents, fileVersion, fillIn, listOf, nsisArgs, pictures, senders } from '../scripts/installer-window.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const PROGRAM = read('engine/installer/window.nsi'), PAGE = read('engine/installer/page/index.html');
const SCRIPT = read('engine/installer/page/window.js'), STYLE = read('engine/installer/page/window.css'), SCENE = read('engine/installer/page/scene.js');
const folder = name => mkdtempSync(join(tmpdir(), `vitre-${name}-`));

test('the page gets its pictures, and nothing it asks for is missing', () => {
  const page = fillIn(PAGE, pictures());
  assert.doesNotMatch(page, /\{\{/);
  assert.equal(page.match(/viewBox="0 0 64 16"/g).length, 1, 'one cat, in its four poses');
  assert.throws(() => fillIn('{{dog}}', pictures()), /asks for dog/);
});

test('the page loads nothing from outside its own folder', () => {
  const files = new Set(readdirSync(new URL('../engine/installer/page', import.meta.url)));
  for (const [, path] of PAGE.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(files.has(path), path);
  for (const text of [PAGE, SCRIPT, SCENE, STYLE]) assert.doesNotMatch(text, /https?:|url\(/);
});

// Internet Explorer 11 draws the page. It leaves out a rule with something newer in it without a word,
// and a script stops at the first thing it cannot read.
test('nothing in the page is newer than what draws it', () => {
  for (const text of [SCRIPT, SCENE]) assert.doesNotMatch(text.replace(/\/\/.*|'[^'\n]*'/g, ''), /=>|`|\b(let|const|class|async|await)\b|\?\.|\?\?|\.\.\./);
  assert.doesNotMatch(STYLE, /var\(|--[a-z]|\bgap:|\binset:|backdrop-filter|color-mix|:is\(|:where\(|:focus-visible|display: grid|\bclamp\(|\bmin\(|\bmax\(|rgb\(\d+ \d+/);
});

test('every part that the scripts look for is on the page', () => {
  const there = new Set([...PAGE.matchAll(/\bid="(\w+)"/g)].map(m => m[1]));
  const wanted = [SCRIPT, SCENE].flatMap(text => [...text.matchAll(/\$\('(\w+)'\)/g)].map(m => m[1]));
  for (const id of [...wanted, 'notch', 'track']) assert.ok(there.has(id), id);
});

// The page is drawn for one size, which the window has to have, and the light for one place in it.
test('the light starts behind the notch', () => {
  const at = (rule, name) => Number(new RegExp(`\\.${rule} \\{[^}]*\\b${name}: (-?\\d+)px`).exec(STYLE)[1]);
  const [, x, y] = /\.beam \{[^}]*transform-origin: (\d+)px (\d+)px/.exec(STYLE).map(Number);
  assert.deepEqual([at('beam', 'left') + x, at('beam', 'top') + y], [at('notch', 'left') + 10, Math.floor(at('notch', 'top') + at('notch', 'height') / 2)]);
  const picture = /PICTURE = \{ width: (\d+), height: (\d+), from: \{ x: (\d+), y: (\d+) \}/.exec(read('scripts/render-installer.mjs')).slice(1).map(Number);
  assert.deepEqual(picture, [at('beam', 'width'), at('beam', 'height'), x, y]);
});

test('the page and the program know the same functions', () => {
  const given = [...PROGRAM.matchAll(/insertmacro GivePage (\w+)/g)].map(m => m[1]).sort();
  assert.deepEqual([...new Set([...SCRIPT.matchAll(/external\.(\w+)\(/g)].map(m => m[1]))].sort(), given);
  for (const name of given) assert.match(PROGRAM, new RegExp(`^Function ${name}\\r?$`, 'm'));
});

// Vitre hands over with one option, which comes in quotes as soon as its folder has a space in it. It must
// never reach Mozilla's installer, which would show its own windows and ask for an administrator.
test('an update is recognised before other options are passed on', () => {
  const start = /Function \.onInit([\s\S]*?)FunctionEnd/.exec(PROGRAM)[1], reads = /Function readUpdate([\s\S]*?)FunctionEnd/.exec(PROGRAM)[1];
  assert.ok(start.indexOf('Call readUpdate') > 0 && start.indexOf('Call readUpdate') < start.indexOf('SetSilent silent'));
  assert.match(reads, /StrCpy \$1 \$0 8\r?\n\s+\$\{If\} \$1 == "\/update="\r?\n\s+StrCpy \$R0 ""/);
  assert.match(read('src/hosts/firefox/updater.mjs'), /`\/update=\$\{/);
  assert.match(SCRIPT, /updating = is\[2\] === '1'/);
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
  write('bin/browser/defaults/preferences/firefox.js', 'pref("vitre.version", "1.09");\n');
  assert.deepEqual(builtInstaller(dist), {
    payload: join(dist, 'install', 'sea', 'vitre-153.9.0.en-US.win64.installer.exe'),
    packaged: join(dist, 'vitre'),
    version: '1.09',
    out: join(dist, 'install', 'vitre-153.9.0.en-US.win64.setup.exe'),
  });
});

// An old installer in the downloads folder must not put an old Vitre over a newer one (issue #446).
test('the window knows what to say to every Vitre that can be there', () => {
  assert.equal(buildOf('[App]\r\nVersion=153.9.0\r\nBuildID=20270101160430\r\n'), '20270101160430');
  assert.throws(() => buildOf('[App]\nVersion=153.9.0\n'), /when it was built/);
  const known = [...new Set([...PROGRAM.matchAll(/StrCpy \$There "(\w+)"/g)].map(m => m[1]))].sort();
  assert.deepEqual(known, ['broken', 'newer', 'none', 'older', 'same']);
  for (const table of ['TITLES', 'SUBTITLES']) {
    const words = new RegExp(`var ${table} = \\{([\\s\\S]+?)\\n  \\};`).exec(SCRIPT)[1];
    assert.deepEqual([...words.matchAll(/^\s+(\w+): '/gm)].map(m => m[1]).sort(), known, table);
  }
});

// After an install that failed it has the age of this one, and must not be opened (issue #457).
test('a Vitre with a file missing is offered a repair', () => {
  const weigh = /Function weighThere([\s\S]*?)FunctionEnd/.exec(PROGRAM)[1], after = weigh.slice(weigh.indexOf('StrCpy $There "same"'));
  assert.match(after, /^StrCpy \$There "same"\s+Call countThere\s+Pop \$0\s+\$\{If\} \$0 <> \$\{FILE_COUNT\}\s+StrCpy \$There "broken"/);
  assert.ok(PROGRAM.indexOf('files.txt" "${FILES}"') < PROGRAM.indexOf('WebBrowser::ShowPage'), 'the list is there before the page asks');
  const stays = /function stays\(\) \{([^}]*)\}/.exec(SCRIPT)[1];
  assert.doesNotMatch(stays, /broken/);
});

test('it is done only after every file was looked at', () => {
  const progress = /Function progress([\s\S]*?)FunctionEnd/.exec(PROGRAM)[1], done = progress.indexOf('StrCpy $Stage "done"');
  assert.equal(progress.match(/StrCpy \$Stage "done"/g).length, 1);
  assert.ok(progress.indexOf('Call countThere') > 0 && progress.indexOf('Call countThere') < done);
  assert.match(progress.slice(0, done), /\$\{If\} \$0 = \$\{FILE_COUNT\}\s+$/);
});

test('Windows gets a version of four numbers', () => {
  assert.deepEqual(['1.09', '1.10', '1.09.2'].map(fileVersion), ['1.9.0.0', '1.10.0.0', '1.9.2.0']);
});

test('what will be copied is counted, in every folder', () => {
  const dir = folder('count');
  mkdirSync(join(dir, 'browser'));
  writeFileSync(join(dir, 'vitre.exe'), 'x'.repeat(1500));
  writeFileSync(join(dir, 'browser', 'omni.ja'), 'x'.repeat(100));
  const { files, kilobytes } = contents(dir);
  assert.equal(kilobytes, 2);
  assert.deepEqual(listOf(files).toString('utf16le').split('\r\n').sort(), ['', '100|browser\\omni.ja', '\ufeff1500|vitre.exe'].sort(), 'the list that the window goes through at the end');
});

test('NSIS is told of every value, and that a warning is an error', () => {
  const args = nsisArgs({ OUT: 'C:\\a b\\x.exe', VERSION: '1' });
  assert.ok(args.includes('-WX') && args.includes('-DOUT=C:\\a b\\x.exe') && args.includes('-DVERSION=1'));
  assert.ok(existsSync(args.at(-1)));
});
