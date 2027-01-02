import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FirefoxStartup } from '../src/hosts/firefox/startup.mjs';

// As much of a Firefox window as it asks for. shell: null where the system has no default browser.
function fakeWindow({ first = false, shell = null, page = 1 } = {}) {
  const prefs = new Map([['browser.startup.page', page]]);
  return {
    Ci: {}, Cc: { '@mozilla.org/browser/clh;1': { getService: () => ({ firstRunProfile: first }) } },
    Services: { prefs: { getIntPref: (name, fallback) => prefs.get(name) ?? fallback, setIntPref: (name, value) => prefs.set(name, value) } },
    getShellService: () => shell,
  };
}

test('it knows the first start of a new profile', () => {
  assert.equal(new FirefoxStartup(fakeWindow({ first: true })).first, true);
  assert.equal(new FirefoxStartup(fakeWindow()).first, false);
  assert.equal(new FirefoxStartup({ ...fakeWindow(), Cc: {} }).first, false, 'nor does it fail without the service');
});

test('starting with the last tabs is a setting of Firefox', () => {
  const startup = new FirefoxStartup(fakeWindow());
  assert.equal(startup.reopens, false);
  startup.setReopens(true);
  assert.equal(startup.reopens, true);
  startup.setReopens(false);
  assert.equal(startup.reopens, false);
});

test('making it the default browser says whether the system went along', async t => {
  t.mock.method(console, 'error', () => {});
  const shell = result => ({ is: false, isDefaultBrowser() { return this.is; }, async setDefaultBrowser() { if (result === 'fails') throw new Error('refused'); this.is = result === 'yes'; } });
  for (const [result, now] of [['yes', true], ['asks', false], ['fails', false]]) {
    const startup = new FirefoxStartup(fakeWindow({ shell: shell(result) }));
    assert.equal(startup.canBeDefault, true);
    assert.equal(await startup.isDefault(), false);
    assert.equal(await startup.makeDefault(), now, result);
  }
  assert.equal(new FirefoxStartup(fakeWindow()).canBeDefault, false, 'and is not offered where there is no way');
});

test('on Linux the entry in the app menu becomes the default where Firefox\'s own way finds no program', async t => {
  t.mock.method(console, 'error', () => {});
  const win = { ...fakeWindow({ shell: { isDefaultBrowser: () => false, async setDefaultBrowser() { throw new Error('no such program'); } } }), setTimeout: done => done() };
  // takes: how often it is asked before the desktop has noticed.
  const entry = (works, takes = 0) => ({ asked: null, made: false, async write({ asked }) { this.asked = asked; }, async makeDefault() { this.made = works; return works; }, async isDefault() { return this.made && takes-- <= 0; } });
  const there = entry(true, 3);
  assert.equal(await new FirefoxStartup(win, { entry: there }).makeDefault(), true);
  assert.equal(there.asked, true, 'and it is written first');
  assert.equal(await new FirefoxStartup(win, { entry: entry(false) }).makeDefault(), false);
  assert.equal(await new FirefoxStartup(win, { entry: { async write() {}, async makeDefault() { throw new Error('not there'); }, async isDefault() { throw new Error('no service'); } } }).makeDefault(), false);
});

test('on a desktop with a choice of its own it is the default only when it is chosen there too', async () => {
  let chosen = false;
  const win = fakeWindow({ shell: { isDefaultBrowser: () => true, setDefaultBrowser: async () => {} } });
  const startup = new FirefoxStartup(win, { desktop: { isChosen: async () => chosen, choose: async () => { chosen = true; } } });
  assert.equal(await startup.isDefault(), false);
  assert.equal(await startup.makeDefault(), true);
  assert.equal(await startup.isDefault(), true);
});
