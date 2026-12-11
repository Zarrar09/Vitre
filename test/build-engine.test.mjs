import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { STEPS, stepsToRun, buildOptions, machCommand, artifacts, targetFor, installerArgs } from '../scripts/build-engine.mjs';

test('every step runs by default, the installer only on Windows', () => {
  assert.deepEqual(stepsToRun({}, 'win32'), STEPS);
  assert.deepEqual(stepsToRun({}, 'linux'), STEPS.filter(s => s !== 'installer'));
});

test('--from resumes and --only runs one step', () => {
  assert.deepEqual(stepsToRun({ from: 'build' }, 'win32'), ['build', 'package', 'installer']);
  assert.deepEqual(stepsToRun({ only: 'package' }, 'linux'), ['package']);
  assert.throws(() => stepsToRun({ only: 'installer' }, 'linux'), /only runs on Windows/);
  assert.throws(() => stepsToRun({ from: 'compile' }, 'win32'), /Unknown step compile/);
  assert.throws(() => stepsToRun({ from: 'build', only: 'package' }, 'win32'), /not both/);
});

test('build options default to the usual MozillaBuild folder', () => {
  const o = buildOptions([], 'win32');
  assert.deepEqual(o.steps, STEPS);
  assert.match(o.mozillabuild.replaceAll('\\', '/'), /mozilla-build$/);
  assert.throws(() => buildOptions(['--fast'], 'win32'), /--fast/);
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

test('artifacts lists packages and installers from dist', () => {
  const obj = mkdtempSync(join(tmpdir(), 'vitre-obj-'));
  mkdirSync(join(obj, 'dist', 'install', 'sea'), { recursive: true });
  writeFileSync(join(obj, 'dist', 'vitre-153.9.0.en-US.win64.zip'), '');
  writeFileSync(join(obj, 'dist', 'notes.txt'), '');
  writeFileSync(join(obj, 'dist', 'install', 'sea', 'vitre-153.9.0.en-US.win64.installer.exe'), '');
  const names = artifacts(obj).map(f => f.replaceAll('\\', '/').split('/').pop()).sort();
  assert.deepEqual(names, ['vitre-153.9.0.en-US.win64.installer.exe', 'vitre-153.9.0.en-US.win64.zip']);
  assert.deepEqual(artifacts(join(obj, 'missing')), []);
});

test('the installer wraps the package zip, not the symbols zip', () => {
  const args = installerArgs(['vitre-153.9.0.en-US.win64.xpt_artifacts.zip', 'vitre-153.9.0.en-US.win64.zip', 'bin']);
  assert.deepEqual(args.slice(0, 2), ['repackage', 'installer']);
  assert.equal(args[args.indexOf('--package') + 1], 'obj-vitre/dist/vitre-153.9.0.en-US.win64.zip');
  assert.equal(args[args.indexOf('--package-name') + 1], 'vitre');
  assert.equal(args[args.indexOf('-o') + 1], 'obj-vitre/dist/install/sea/vitre-153.9.0.en-US.win64.installer.exe');
  assert.throws(() => installerArgs(['bin']), /package step first/);
});
