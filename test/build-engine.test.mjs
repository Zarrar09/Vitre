import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { STEPS, stepsToRun, buildOptions, filesCommands, machCommand, artifacts, targetFor, installerArgs, staleResources, leftovers, unpackedAddons, MEASURED, MOZILLA_STUB } from '../scripts/build-engine.mjs';
import { excessPath, objdir } from '../scripts/engine-lib.mjs';

test('every step runs by default, the installer and its window only on Windows', () => {
  assert.deepEqual(stepsToRun({}, 'win32'), STEPS);
  assert.deepEqual(stepsToRun({}, 'linux'), ['fetch', 'import', 'bootstrap', 'build', 'package']);
});

test('--from resumes and --only runs one step', () => {
  assert.deepEqual(stepsToRun({ from: 'build' }, 'win32'), ['build', 'package', 'installer', 'window']);
  assert.deepEqual(stepsToRun({ only: 'package' }, 'linux'), ['package']);
  assert.throws(() => stepsToRun({ only: 'installer' }, 'linux'), /only runs on Windows/);
  assert.throws(() => stepsToRun({ from: 'compile' }, 'win32'), /Unknown step compile/);
  assert.throws(() => stepsToRun({ from: 'build', only: 'package' }, 'win32'), /one of/);
});

test('build options default to the usual MozillaBuild folder', () => {
  const o = buildOptions([], 'win32');
  assert.deepEqual(o.steps, STEPS);
  assert.match(o.mozillabuild.replaceAll('\\', '/'), /mozilla-build$/);
  assert.throws(() => buildOptions(['--fast'], 'win32'), /--fast/);
  assert.equal(o.release, false);
  assert.equal(buildOptions(['--release'], 'win32').release, true);
});

test('mach runs through MozillaBuild bash on Windows with the platform mozconfig', () => {
  const c = machCommand(['build', 'installer'], { platform: 'win32', mozillabuild: 'C:/mozilla-build', env: { PATH: 'x' } });
  assert.match(c.command.replaceAll('\\', '/'), /mozilla-build\/msys2\/usr\/bin\/bash\.exe$/);
  assert.deepEqual(c.args, ['--login', '-c', './mach build installer']);
  assert.equal(c.env.MOZCONFIG, 'vitre-mozconfigs/windows');
  assert.equal(c.env.MOZILLABUILD, 'C:\\mozilla-build\\');
  assert.equal(c.env.MSYS2_PATH_TYPE, 'inherit');
  assert.equal(c.env.CHERE_INVOKING, '1');
  assert.equal(c.env.PATH, 'x');
});

test('a build for people to install has its own options and folder', () => {
  assert.equal(machCommand(['build'], { platform: 'linux', env: {} }).env.VITRE_RELEASE, undefined);
  assert.equal(machCommand(['build'], { platform: 'linux', env: {}, release: true }).env.VITRE_RELEASE, '1');
  assert.notEqual(objdir({ release: true }), objdir());
  const mozconfig = name => readFileSync(new URL(`../engine/mozconfigs/${name}`, import.meta.url), 'utf8');
  assert.match(mozconfig('common'), new RegExp(`MOZ_OBJDIR=@TOPSRCDIR@/${objdir()}\\n`));
  assert.match(mozconfig('release'), new RegExp(`MOZ_OBJDIR=@TOPSRCDIR@/${objdir({ release: true })}\\n`));
});

test('a folder too long for make on Windows is told before the build, not at its end (issue #228)', () => {
  const src = length => 'C:/'.padEnd(length, 'x');
  assert.equal(excessPath(src(47), { release: true }, 'win32'), 0);
  assert.equal(excessPath(src(52), { release: true }, 'win32'), 4);
  assert.equal(excessPath(src(52), {}, 'win32'), 0, 'the build for development has more room');
  assert.equal(excessPath(src(200), { release: true }, 'linux'), 0);
});

test('mach arguments with spaces or quotes are quoted for bash', () => {
  const c = machCommand(['build', "it's here"], { platform: 'win32' });
  assert.equal(c.args[2], "./mach build 'it'\\''s here'");
});

test('mach runs directly elsewhere', () => {
  const c = machCommand(['package'], { platform: 'linux', env: {} });
  assert.equal(c.command, './mach');
  assert.deepEqual(c.args, ['package']);
  assert.equal(c.env.MOZCONFIG, 'vitre-mozconfigs/linux');
  assert.equal(targetFor('darwin'), 'macos');
  assert.equal(targetFor('aix'), null);
});

test('artifacts lists the package and the installer to give to people, not the one inside it', () => {
  const obj = mkdtempSync(join(tmpdir(), 'vitre-obj-'));
  mkdirSync(join(obj, 'dist', 'install', 'sea'), { recursive: true });
  writeFileSync(join(obj, 'dist', 'vitre-153.9.0.en-US.win64.zip'), '');
  for (const name of ['notes.txt', 'vitre-153.9.0.en-US.win64.installer.exe', 'vitre-153.9.0.en-US.win64.xpt_artifacts.zip']) writeFileSync(join(obj, 'dist', name), '');
  writeFileSync(join(obj, 'dist', 'install', 'sea', 'vitre-153.9.0.en-US.win64.installer.exe'), '');
  writeFileSync(join(obj, 'dist', 'install', 'vitre-153.9.0.en-US.win64.setup.exe'), '');
  const names = artifacts(obj).map(f => f.replaceAll('\\', '/').split('/').pop()).sort();
  assert.deepEqual(names, ['vitre-153.9.0.en-US.win64.setup.exe', 'vitre-153.9.0.en-US.win64.zip']);
  assert.deepEqual(artifacts(join(obj, 'missing')), []);
});

test('a package without an add-on of the build is told (issue #345)', () => {
  const dist = mkdtempSync(join(tmpdir(), 'vitre-pack-'));
  const add = (folder, name) => { const at = join(dist, folder, 'distribution', 'extensions'); mkdirSync(at, { recursive: true }); writeFileSync(join(at, name), ''); };
  assert.deepEqual(unpackedAddons(dist), [], 'none built in');
  add('bin', 'blocker.xpi');
  assert.deepEqual(unpackedAddons(dist), ['blocker.xpi']);
  add('vitre', 'blocker.xpi');
  assert.deepEqual(unpackedAddons(dist), []);
});

test('the installer wraps the package zip, not the symbols zip', () => {
  const args = installerArgs(['vitre-153.9.0.en-US.win64.xpt_artifacts.zip', 'vitre-153.9.0.en-US.win64.zip', 'bin']);
  assert.deepEqual(args.slice(0, 2), ['repackage', 'installer']);
  assert.equal(args[args.indexOf('--package') + 1], 'obj-vitre/dist/vitre-153.9.0.en-US.win64.zip');
  assert.equal(args[args.indexOf('--package-name') + 1], 'vitre');
  assert.equal(args[args.indexOf('-o') + 1], 'obj-vitre/dist/install/sea/vitre-153.9.0.en-US.win64.installer.exe');
  assert.throws(() => installerArgs(['bin']), /package step first/);
});

test('resource files older than the branding are rebuilt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-res-'));
  const w = (p, when) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), 'x'); utimesSync(join(dir, p), when, when); };
  w('app/vitre.exe.res', 1000);
  w('app/pbproxy/private_browsing.exe.res', 3000);
  w('app/vitre.exe', 1000);
  w('branding/firefox.ico', 2000);
  w('branding/content/about.png', 1500);
  const stale = staleResources(join(dir, 'app'), join(dir, 'branding'));
  assert.deepEqual(stale, [join(dir, 'app', 'vitre.exe.res')]);
  assert.deepEqual(staleResources(join(dir, 'missing'), join(dir, 'branding')), []);
});

test('a release is packed again without compiling', () => {
  assert.deepEqual(buildOptions(['--release', '--repack'], 'win32').steps, ['import', 'files', 'package', 'installer', 'window']);
  assert.deepEqual(buildOptions(['--repack'], 'linux').steps, ['import', 'files', 'package']);
  assert.throws(() => buildOptions(['--repack', '--from', 'build']), /one of/);
  const line = ({ args }) => args.at(-1);
  assert.deepEqual(filesCommands('obj-r', { platform: 'win32', mozbuild: 'C:\\Users\\x\\.mozbuild', release: true }).map(line),
    ['./mach build-backend -b FasterMake', 'C:/Users/x/.mozbuild/mozmake/mozmake.exe -C obj-r/faster -j8 -s',
      'C:/Users/x/.mozbuild/mozmake/mozmake.exe -C obj-r/browser/installer/windows -s uninstaller']);
  assert.deepEqual(filesCommands('obj-r', { platform: 'linux', env: {} }).map(c => c.command), ['./mach', 'make']);
});

test('a release clears what the last one left, but for the measuring build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-left-'));
  for (const name of [MEASURED, 'browser', 'dist']) mkdirSync(join(dir, name));
  writeFileSync(join(dir, 'config.status'), 'x');
  assert.deepEqual(leftovers(dir).sort(), ['browser', 'config.status', 'dist'].map(name => join(dir, name)));
  assert.deepEqual(leftovers(join(dir, 'missing')), []);
});

test('the installer uses the stub it is given', () => {
  const args = installerArgs(['vitre-153.9.0.en-US.win64.zip'], 'obj-vitre', 'obj-vitre/vitre-7zSD.Win32.sfx');
  assert.equal(args[args.indexOf('--sfx-stub') + 1], 'obj-vitre/vitre-7zSD.Win32.sfx');
  const plain = installerArgs(['vitre-153.9.0.en-US.win64.zip']);
  assert.equal(plain[plain.indexOf('--sfx-stub') + 1], MOZILLA_STUB);
});
