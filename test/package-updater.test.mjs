import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FirefoxPackageUpdater } from '../src/hosts/firefox/package-updater.mjs';
import { firefoxRelease } from '../src/hosts/firefox/release.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';

const FILE = { url: 'https://example.test/Vitre-linux-x64.deb', size: 1, sha256: 'ab' }, PATH = '/home/ada/.cache/vitre/Vitre-linux-x64-ab.deb';

// A computer where Vitre came as a package. ends: what the system's question for the password ends with.
function computer({ os = 'Linux', name = 'Vitre', helper = true, asks = true, ends = 0, stays = false } = {}) {
  const log = { ran: [], quit: [], prefs: new Map() };
  const file = path => ({ path, append(part) { this.path += `/${part}`; }, exists() { return helper && this.path.endsWith('/install-update'); }, isWritable: () => false, initWithPath(at) { this.path = at; } });
  const win = {
    Ci: { nsIAppStartup: { eAttemptQuit: 2, eRestart: 16 } },
    Cc: {
      '@mozilla.org/file/local;1': { createInstance: () => file('') },
      '@mozilla.org/process/util;1': { createInstance: () => ({ exitValue: ends, init(at) { this.program = at.path; }, runwAsync(args, count, { observe }) { log.ran.push([this.program, ...args]); observe(null, 'process-finished'); } }) },
      '@mozilla.org/supports-PRBool;1': { createInstance: () => ({ data: false }) },
    },
    Services: {
      appinfo: { OS: os, name, version: '153.9.0' }, dirsvc: { get: () => file('/opt/vitre') }, startup: { quit: how => log.quit.push(how) },
      obs: { notifyObservers: answer => { answer.data = stays; } },
      prefs: { getStringPref: () => '1.09', setBoolPref: (key, value) => log.prefs.set(key, value), clearUserPref: key => log.prefs.delete(key) },
    },
    IOUtils: { exists: async path => path !== '/usr/bin/pkexec' || asks, computeHexDigest: async () => 'ab' }, PathUtils: {},
  };
  return { win, log };
}

test('only where the package put Vitre, and then the package is what it looks for', () => {
  assert.equal(FirefoxPackageUpdater.supportedBy(computer().win), true);
  for (const other of [{ os: 'WINNT' }, { name: 'Firefox' }, { helper: false }]) assert.equal(FirefoxPackageUpdater.supportedBy(computer(other).win), false, JSON.stringify(other));
  const release = firefoxRelease(computer().win, new MemoryPrefs());
  assert.equal(release.file, 'Vitre-linux-x64.deb');
  assert.ok(release.update instanceof FirefoxPackageUpdater);
  assert.equal(firefoxRelease(computer({ helper: false }).win, new MemoryPrefs()).file, 'Vitre-linux-x64.tar.xz', 'a system of its own kind brings its own, and the page shows the archive');
});

test('the system is asked, and Vitre opens again once the new one is installed', async () => {
  const { win, log } = computer();
  assert.equal(await new FirefoxPackageUpdater(win).run(PATH, FILE), true);
  assert.deepEqual(log.ran, [['/usr/bin/pkexec', '/opt/vitre/install-update', PATH, 'ab']]);
  assert.deepEqual(log.quit, [2 | 16]);
  assert.equal(log.prefs.size, 1, 'the tabs come back');
});

test('without the password everything stays as it was', async () => {
  const { win, log } = computer({ ends: 126 });
  assert.equal(await new FirefoxPackageUpdater(win).run(PATH, FILE), false);
  assert.equal(log.quit.length + log.prefs.size, 0);
});

test('it says why it did not work', async () => {
  for (const [how, reason] of [[{ ends: 1 }, /could not be installed/], [{ asks: false }, /release page/]]) {
    const { win, log } = computer(how);
    await assert.rejects(new FirefoxPackageUpdater(win).run(PATH, FILE), reason);
    assert.equal(log.quit.length + log.prefs.size, 0);
  }
  const { win, log } = computer({ stays: true });
  assert.equal(await new FirefoxPackageUpdater(win).run(PATH, FILE), false, 'a page with something unsaved');
  assert.equal(log.ran.length, 0);
});
