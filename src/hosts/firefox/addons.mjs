// Built-in add-ons (engine/addons.json) that also run in private windows, such as uBlock
// Origin: an ad blocker that stops at a private window protects least where it matters most.
// Firefox installs a distribution add-on without that permission, so Vitre grants it once per
// profile, the first time it finds the add-on. Someone who later turns it off in about:addons
// keeps it off, and a removed add-on is left removed.

export const PRIVATE_ADDONS_PREF = 'vitre.addons.privateBrowsing';
export const GRANTED_PREF = 'vitre.addons.privateBrowsingGranted';
// Firefox sets this once it has installed a distribution add-on into the profile.
const INSTALLED_PREF = id => `extensions.installedDistroAddon.${id}`;
const RESTART = new URL('./VitreAddonRestart.sys.mjs', import.meta.url).href;
const PRIVATE_PERMS = { permissions: ['internal:privateBrowsingAllowed'], origins: [] };

const ids = value => value.split(',').map(s => s.trim()).filter(Boolean);

// Returns the ids granted now. Cheap when there is nothing left to do: two pref reads.
export async function allowBuiltInAddonsInPrivate({ Services, ChromeUtils, WebExtensionPolicy }) {
  const prefs = Services.prefs;
  const done = new Set(ids(prefs.getStringPref(GRANTED_PREF, '')));
  const pending = ids(prefs.getStringPref(PRIVATE_ADDONS_PREF, '')).filter(id => !done.has(id));
  if (!pending.length) return [];

  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
  const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');
  const granted = [];
  for (const id of pending) {
    const addon = await AddonManager.getAddonByID(id);
    if (!addon) {
      // Installed once and since removed: nothing to grant, now or later.
      if (prefs.getBoolPref(INSTALLED_PREF(id), false)) done.add(id);
      continue;
    }
    await ExtensionPermissions.add(id, PRIVATE_PERMS, WebExtensionPolicy.getByID(id)?.extension);
    // As about:addons does: a running add-on restarts to pick up the permission.
    if (addon.isActive) await ChromeUtils.importESModule(RESTART).restartAddon(addon);
    done.add(id);
    granted.push(id);
  }
  prefs.setStringPref(GRANTED_PREF, [...done].join(','));
  return granted;
}
