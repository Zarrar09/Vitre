import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BEFORE, FirefoxFolderUpdater, NEXT, SWAP } from '../src/hosts/firefox/folder-updater.mjs';

const ended = child => new Promise(resolve => child.once('exit', resolve));
const soon = async (fn, ms = 5000) => { for (const end = Date.now() + ms; !fn() && Date.now() < end;) await new Promise(r => setTimeout(r, 20)); return fn(); };

// A folder whose program writes down which one it is. Its name has signs the shell would take apart.
function setup({ withNew = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'vitre-')), folder = join(home, "my $HOME's vitre"), said = join(home, 'said');
  const put = (at, name) => { mkdirSync(at); writeFileSync(join(at, 'vitre'), `#!/bin/sh\necho ${name} > '${said}'\n`); chmodSync(join(at, 'vitre'), 0o755); };
  put(folder, 'before');
  mkdirSync(join(folder, 'distribution'));
  writeFileSync(join(folder, 'distribution', 'policies.json'), 'mine');
  if (withNew) put(folder + NEXT, 'after');
  return { home, folder, said };
}

test('the new folder takes the place of the old one once the browser has closed', { skip: process.platform === 'win32' }, async () => {
  const { home, folder, said } = setup(), browser = spawn('sleep', ['30']);
  const swap = spawn('/bin/sh', ['-c', SWAP, 'vitre-update', String(browser.pid), folder]), over = ended(swap);
  await new Promise(r => setTimeout(r, 400));
  assert.ok(existsSync(folder + NEXT), 'not while it runs');
  browser.kill();
  assert.equal(await over, 0);
  assert.ok(await soon(() => existsSync(said) && readFileSync(said, 'utf8')));
  assert.equal(readFileSync(said, 'utf8'), 'after\n', 'and the new one is opened');
  assert.ok(await soon(() => !existsSync(folder + BEFORE)));
  assert.equal(existsSync(folder + NEXT), false);
  assert.equal(readFileSync(join(folder, 'distribution', 'policies.json'), 'utf8'), 'mine', 'rules somebody put there stay');
  rmSync(home, { recursive: true });
});

test('without a new folder the old one comes back and is opened', { skip: process.platform === 'win32' }, async () => {
  const { home, folder, said } = setup({ withNew: false }), browser = spawn('true');
  await ended(browser);
  await ended(spawn('/bin/sh', ['-c', SWAP, 'vitre-update', String(browser.pid), folder], { stdio: 'ignore' }));
  assert.ok(await soon(() => existsSync(said) && readFileSync(said, 'utf8')));
  assert.equal(readFileSync(said, 'utf8'), 'before\n');
  rmSync(home, { recursive: true });
});

test('only a folder of the user is changed', () => {
  const win = ({ os = 'Linux', name = 'Vitre', folder = true, parent = true }) => ({
    Ci: {}, Services: { appinfo: { OS: os, name }, dirsvc: { get: () => ({ isWritable: () => folder, parent: { isWritable: () => parent } }) } },
  });
  assert.equal(FirefoxFolderUpdater.supportedBy(win({})), true);
  for (const other of [{ os: 'WINNT' }, { name: 'Firefox' }, { folder: false }, { parent: false }]) assert.equal(FirefoxFolderUpdater.supportedBy(win(other)), false, JSON.stringify(other));
});
