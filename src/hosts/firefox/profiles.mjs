// The contract's ProfileHost on Firefox's own profiles (issue #285). Firefox has all that is under them:
// a list that every running Vitre shares, a folder for each, and a way to start or bring forward the one
// that is asked for. A name is Firefox's too. A look is a pref that Firefox shares between the profiles,
// one for each, so a change shows in all of them, and so is whether the start asks for one.

import { Emitter } from '../../core/emitter.mjs';
import { FIRST_NAME, cleanName, firstSettings, readLook, sameLook } from '../../core/profiles.mjs';
import { SCHEMA } from '../../core/schema.mjs';
import { FirefoxFiles } from './files.mjs';
import { mayQuit, quit } from './quitting.mjs';

const SERVICE = 'resource:///modules/profiles/SelectableProfileService.sys.mjs';
const TOLD = 'sps-profiles-updated';
const LOOK = 'vitre.profiles.look.';
const ASKS = 'vitre.profiles.asks';
const CREATED = 'browser.profiles.created';
const ONLY = 0;            // the id of the one there is before Firefox keeps a list
const CLEARS_WITHIN_S = 180;
const READ_AGAIN = 'profiles-updated';
const WHERE = 'vitre';     // who asked for a new one, for the note Firefox keeps in it
// What belongs to how Vitre is set up and is a file, so that it goes along to a profile like this one.
const SETUP_FOLDERS = ['vitre-backgrounds', 'vitre-icons'];
const refuse = reason => Object.assign(new Error(reason), { reason });
// The shared prefs are kept as bytes, so what is written has none that are more than one.
const plain = value => JSON.stringify(value).replace(/[^\x20-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const serviceOf = win => win.ChromeUtils.importESModule(SERVICE).SelectableProfileService;

export class FirefoxProfiles {
  #win; #service; #files; #start;
  #events = new Emitter();
  #observer = { observe: () => { this.#follow(); this.#events.emit('change'); } };

  // Not in a profile that was given on the command line: Firefox has none beside that.
  static supportedBy(win) {
    try { return serviceOf(win).isEnabled; } catch { return false; }
  }

  // start(profile): how one is opened, where that is not in a window beside this one (the window that
  // asks at the start).
  constructor(win, { start = null } = {}) {
    this.#win = win;
    this.#service = serviceOf(win);
    this.#files = new FirefoxFiles(win);
    this.#start = start ?? (profile => this.#service.launchInstance(profile, []));
    win.Services.obs.addObserver(this.#observer, TOLD);
  }

  on(name, fn) { return this.#events.on(name, fn); }

  get shared() { return this.#win.Services.prefs.getBoolPref(CREATED, false); }

  async read() {
    const kept = await this.#all();
    if (!kept.length) return [this.#info({ id: ONLY, name: FIRST_NAME }, null)];
    const looks = new Map((await this.#service.getAllDBPrefs()).map(({ name, value }) => [name, value]));
    return kept.map(profile => this.#info(profile, looks.get(LOOK + profile.id)));
  }

  async #all() {
    await this.#service.init();
    return this.#service.getAllProfiles();
  }

  #info(profile, kept) {
    let look = null;
    try { look = JSON.parse(kept); } catch { /* not one of ours */ }
    const { id, name, path } = profile, current = id === ONLY || id === this.#service.currentProfile?.id;
    return { id, name, current, look: readLook(look), known: !!look, last: this.#service.groupToolkitProfile?.rootDir.path === path, photo: this.#files.pictureUrl(look?.picture, path) };
  }

  async open(id) { return this.#start(await this.#service.getProfile(id)); }

  async create({ name, look, like = null, photo = null, badge = null }) {
    await this.#listed();
    const copied = like === null ? null : await this.#settingsOf(await this.#service.getProfile(like || this.#service.currentProfile.id));
    const profile = await this.#service.createNewProfile(false, null, WHERE);
    const picture = photo ? await this.#files.keepPicture(photo, profile.path) : look.picture;
    const wanted = { ...look, picture };
    if (copied) await this.#copyFolders(copied.path, profile.path);
    await this.#startWith(profile.path, { ...firstSettings(wanted, copied?.values, SCHEMA), 'state.welcomed': true });
    await this.#describe(profile, { name, look: wanted, badge });
    if (await this.#service.getProfileCount() === 2) await this.setAsks(true);
    return profile.id;
  }

  async update(id, { name, look, photo = null, badge = null }) {
    await this.#listed();
    const profile = id === ONLY ? this.#service.currentProfile : await this.#service.getProfile(id);
    const picture = photo ? { picture: await this.#files.keepPicture(photo, profile.path) } : {};
    await this.#describe(profile, { name, look: look || photo ? { ...look, ...picture } : null, badge });
  }

  async #describe(profile, { name, look, badge }) {
    if (look) await this.#keepLook(profile.id, look);
    const wanted = cleanName(name);
    if (wanted && wanted !== profile.name) await profile.setNameAsync(wanted);
    if (badge) await this.#pin(profile, badge);
  }

  // Firefox shares a pref once it is told of it, and from then on by itself.
  async #keepLook(id, look) {
    const { prefs } = this.#win.Services, name = LOOK + id;
    let before = null;
    try { before = JSON.parse(prefs.getStringPref(name)); } catch { /* the first one */ }
    const next = { ...readLook(before), ...look };
    if (before && sameLook(readLook(before), next)) return;
    prefs.setStringPref(name, plain(next));
    await this.#service.trackPref(name);
  }

  // The badge is the profile's picture to Firefox, which has it on the taskbar when there are several.
  // It keeps the ones before as well, which nothing uses any more.
  async #pin(profile, badge) {
    const old = profile.hasCustomAvatar ? profile.getAvatarPath() : null;
    await profile.setAvatar(badge);
    if (old) await this.#win.IOUtils.remove(old, { ignoreAbsent: true }).catch(() => {});
  }

  // Firefox makes its list when it is first needed, with the profile in use as the first on it, and
  // would ask at every start from then on.
  async #listed() {
    if ((await this.#all()).length) return;
    await this.#service.maybeSetupDataStore();
    await this.#service.currentProfile.setNameAsync(FIRST_NAME);
    await this.setAsks(false);
  }

  async remove(id) {
    const all = await this.#all(), profile = all.find(p => p.id === id), rest = all.filter(p => p.id !== id);
    if (!profile || !rest.length) throw refuse('The last profile cannot be deleted');
    if (id === this.#service.currentProfile?.id) return this.#removeOwn(rest);
    const { groupToolkitProfile } = this.#service;
    const isNext = groupToolkitProfile.rootDir.equals(await profile.rootDir), badge = profile.hasCustomAvatar ? profile.getAvatarPath() : null;
    try { await this.#service.deleteProfile(profile); } catch (e) {
      console.error('Vitre: deleting a profile', e);
      throw refuse(`Close the window of ${profile.name} first`);
    }
    // The one that Vitre would have opened next.
    if (isNext) await this.#service.setDefaultProfileForGroup(rest[0]);
    if (badge) await this.#win.IOUtils.remove(badge, { ignoreAbsent: true }).catch(() => {});
    await this.#forget(id);
    if (rest.length === 1) await this.setAsks(false);
  }

  // Its folder goes once this Vitre has closed, and another takes over.
  async #removeOwn(rest) {
    if (!mayQuit(this.#win)) return;
    const id = this.#service.currentProfile.id;
    if (rest.length === 1) await this.setAsks(false);
    await this.#forget(id);
    await this.#service.deleteCurrentProfile().catch(e => this.#clearAfterwards(e));
    await this.#start(rest[0]);
    quit(this.#win);
  }

  // Firefox starts a process of its own that waits for this one to close and deletes the folder. Windows
  // does not let one go that was started by a program that keeps all of its own together, and then
  // Firefox gives up. One that stays with the others does as well.
  async #clearAfterwards(e) {
    const { Ci, Services } = this.#win, id = this.#service.currentProfile.id;
    if ((await this.#all()).some(p => p.id === id)) throw e;
    const folders = ['ProfD', 'ProfLD'].map(name => Services.dirsvc.get(name, Ci.nsIFile).path);
    this.#service.execProcess(['--backgroundtask', 'removeProfileFiles', ...folders, String(CLEARS_WITHIN_S)]);
  }

  async openOthers() {
    const own = this.#service.currentProfile?.id;
    return (await this.#all()).filter(p => p.id !== own && this.#isOpen(p)).map(p => p.name);
  }

  // One that is open takes a message, here that it should read the list again.
  #isOpen(profile) {
    try { this.#service.sendCommandLine(profile.path, [`--${READ_AGAIN}`], false); return true; } catch { return false; }
  }

  async #forget(id) {
    this.#win.Services.prefs.clearUserPref(LOOK + id);
    await this.#service.trackPref(LOOK + id);
  }

  // The setting is in the profile that is open. Before there is one, only the list of profiles knows.
  get asks() {
    const { currentProfile, groupToolkitProfile } = this.#service;
    return currentProfile ? this.#win.Services.prefs.getBoolPref(ASKS, false) : !!groupToolkitProfile?.showProfileSelector;
  }

  async setAsks(on) {
    this.#win.Services.prefs.setBoolPref(ASKS, on);
    await this.#service.trackPref(ASKS);
    await this.#service.setShowProfileSelectorWindow(on);
  }

  // Another Vitre may have changed it. This one has the old answer in mind, and would write it down with
  // the next thing it has to say about profiles.
  #follow() {
    const kept = this.#service.groupToolkitProfile;
    if (kept && kept.showProfileSelector !== this.asks) kept.showProfileSelector = this.asks;
  }

  // ---- What a new one starts with

  // Vitre's settings in a profile, as { path, values }. Those of the one in use are the prefs of this
  // Vitre; of another they are in the file that Firefox keeps them in.
  async #settingsOf(profile) {
    const { IOUtils, PathUtils, Services } = this.#win, values = {};
    const add = (name, value) => { try { if (SCHEMA[name]) values[name] = JSON.parse(value); } catch { /* one that is not ours to read */ } };
    if (profile.id === this.#service.currentProfile?.id) {
      const branch = Services.prefs.getBranch('vitre.');
      for (const name of branch.getChildList('')) if (branch.prefHasUserValue(name)) add(name, branch.getStringPref(name, ''));
    } else {
      const text = await IOUtils.readUTF8(PathUtils.join(profile.path, 'prefs.js')).catch(() => '');
      for (const [, name, value] of text.matchAll(/^user_pref\("vitre\.([\w.-]+)", ("(?:[^"\\]|\\.)*")\);/gm)) add(name, JSON.parse(value));
    }
    return { path: profile.path, values };
  }

  async #startWith(path, values) {
    const lines = Object.entries(values).map(([key, value]) => `user_pref(${JSON.stringify(`vitre.${key}`)}, ${JSON.stringify(plain(value))});\n`);
    await this.#win.IOUtils.writeUTF8(this.#win.PathUtils.join(path, 'prefs.js'), lines.join(''), { mode: 'appendOrCreate' });
  }

  async #copyFolders(from, to) {
    const { IOUtils, PathUtils } = this.#win;
    for (const folder of SETUP_FOLDERS) {
      const source = PathUtils.join(from, folder);
      if (await IOUtils.exists(source)) await IOUtils.copy(source, PathUtils.join(to, folder), { recursive: true });
    }
  }

  dispose() { this.#win.Services.obs.removeObserver(this.#observer, TOLD); }
}
