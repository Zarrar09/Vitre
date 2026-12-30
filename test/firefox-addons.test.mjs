import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowBuiltInAddonsInPrivate, PRIVATE_ADDONS_PREF, GRANTED_PREF } from '../src/hosts/firefox/addons.mjs';

const UBO = 'uBlock0@raymondhill.net';

function fakeFirefox({ installed = [UBO], everInstalled = installed, prefs: initial = {} } = {}) {
  const prefs = new Map(Object.entries({ [PRIVATE_ADDONS_PREF]: UBO, ...initial }));
  for (const id of everInstalled) prefs.set(`extensions.installedDistroAddon.${id}`, true);
  const log = [];
  const addons = new Map(installed.map(id => [id, { id, isActive: true }]));
  const modules = {
    'resource://gre/modules/AddonManager.sys.mjs': { AddonManager: { getAddonByID: async id => addons.get(id) ?? null } },
    'resource://gre/modules/ExtensionPermissions.sys.mjs': { ExtensionPermissions: { add: async (id, perms, ext) => log.push(`grant ${id} ${perms.permissions.join()} ${ext ? 'live' : 'idle'}`) } },
  };
  return {
    log, prefs,
    env: {
      Services: { prefs: {
        getStringPref: (k, d) => prefs.get(k) ?? d,
        getBoolPref: (k, d) => prefs.get(k) ?? d,
        setStringPref: (k, v) => prefs.set(k, v),
      } },
      ChromeUtils: { importESModule: url => { log.push(`import ${url.split('/').pop()}`); return modules[url] ?? { restartAddon: async ({ id }) => log.push(`restart ${id}`) }; } },
      WebExtensionPolicy: { getByID: id => ({ extension: { id } }) },
    },
  };
}

test('a built-in add-on is allowed in private windows once, and restarted to take it', async () => {
  const ff = fakeFirefox();
  assert.deepEqual(await allowBuiltInAddonsInPrivate(ff.env), [UBO]);
  assert.ok(ff.log.includes(`grant ${UBO} internal:privateBrowsingAllowed live`));
  assert.ok(ff.log.includes(`restart ${UBO}`));
  assert.equal(ff.prefs.get(GRANTED_PREF), UBO);

  ff.log.length = 0;
  assert.deepEqual(await allowBuiltInAddonsInPrivate(ff.env), []);
  assert.deepEqual(ff.log, [], 'later windows load nothing and change nothing, so a user who turned it off keeps it off');
});

test('a removed add-on is not granted, and is not looked up again', async () => {
  const ff = fakeFirefox({ installed: [], everInstalled: [UBO] });
  assert.deepEqual(await allowBuiltInAddonsInPrivate(ff.env), []);
  assert.equal(ff.prefs.get(GRANTED_PREF), UBO);
  ff.log.length = 0;
  await allowBuiltInAddonsInPrivate(ff.env);
  assert.deepEqual(ff.log, []);
});

test('an add-on Firefox has not installed yet is tried again next time', async () => {
  const ff = fakeFirefox({ installed: [], everInstalled: [] });
  assert.deepEqual(await allowBuiltInAddonsInPrivate(ff.env), []);
  assert.equal(ff.prefs.get(GRANTED_PREF), '');
});
