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
