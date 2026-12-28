import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIGHTS, NAME_LENGTH, cleanName, firstSettings, freeLight, freePet, initialsOf, readLook, sameLook } from '../src/core/profiles.mjs';
import { PET_NAMES } from '../src/core/pet.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { Settings, validate } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { Emitter } from '../src/core/emitter.mjs';
import { OwnProfile } from '../src/ui/own-profile.mjs';
import { FirefoxProfiles } from '../src/hosts/firefox/profiles.mjs';

const FRESH = { light: 'aurora', pet: 'cat', picture: '' };
const turn = () => new Promise(resolve => setImmediate(resolve));

test('a look is read whole, whatever was kept', () => {
  assert.deepEqual(readLook(null), FRESH);
  assert.deepEqual(readLook({ light: 'tide', pet: 'none', picture: 'ZM' }), { light: 'tide', pet: 'none', picture: 'ZM' });
  assert.deepEqual(readLook({ light: 'toString', pet: 'dragon', picture: '../a.webp', more: 1 }), FRESH);
  assert.ok(sameLook({ ...FRESH, more: 1 }, FRESH) && !sameLook({ ...FRESH, pet: 'dog' }, FRESH));
});

test('a name is without room around and in it, and not too long', () => {
  assert.equal(cleanName('  Night \n shift '), 'Night shift');
  assert.equal(cleanName('x'.repeat(60)).length, NAME_LENGTH);
  assert.deepEqual([undefined, '   '].map(cleanName), ['', '']);
});

test('the initials are a picture the setting takes, for any name', () => {
  assert.deepEqual(['Sara', 'night shift now', '(work) 2', 'زرار', '!'].map(initialsOf), ['S', 'NS', 'W2', 'ز', 'V']);
  for (const name of ['Sara', 'night shift', 'straße ßa', '!']) assert.ok(validate(SCHEMA['profile.picture'], initialsOf(name)).ok, name);
});

test('the next one gets a light and a pet that nobody has yet', () => {
  const having = (...looks) => looks.map(look => ({ look }));
  assert.equal(freeLight(having({ light: 'aurora' }, { light: 'dusk' })), 'tide');
  assert.equal(freePet(having({ pet: 'cat' }, { pet: 'dog' })), 'fox');
  assert.equal(freeLight(having(...Object.keys(LIGHTS).map(light => ({ light })))), 'aurora', 'all are taken');
});

test('every light goes with settings that there are', () => {
  for (const light of Object.keys(LIGHTS)) {
    const first = firstSettings({ light, pet: 'fox', picture: '' }, null, SCHEMA);
    assert.deepEqual(Object.keys(first).sort(), ['appearance.accent', 'appearance.background', 'notch.pet', 'profile.picture'], light);
  }
});

test('one that is like another has its settings, but a pet and a picture of its own', () => {
  const copied = { 'appearance.accent': '#ff9f0a', 'notch.pet': 'dog', 'profile.picture': 'ZM', 'no.such': 1, 'layout.topBar': 'nonsense' };
  assert.deepEqual(firstSettings({ light: 'tide', pet: 'fox', picture: '' }, copied, SCHEMA), { 'appearance.accent': '#ff9f0a', 'notch.pet': 'fox', 'profile.picture': '' });
});

// ---- The one in use, beside its settings

class FakeProfiles extends Emitter {
  shared = true; updates = [];
  own = { id: 1, name: 'Personal', look: { ...FRESH }, known: true, current: true, last: true, photo: null };
  async read() { return [{ ...this.own }, { id: 2, name: 'Work', look: { ...FRESH, pet: 'dog' }, known: true, current: false, last: false, photo: null }]; }
  async update(id, { name, look }) { this.updates.push([id, look.pet, look.picture]); this.own = { ...this.own, name, look, known: true }; }
}

test('a pet that is changed in the settings is the profile\'s too, once somebody stopped trying them', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const profiles = new FakeProfiles(), settings = new Settings(new MemoryPrefs(), SCHEMA), own = new OwnProfile({ profiles, settings });
  await turn();
  for (const pet of ['dog', 'frog', 'ghost']) { settings.set('notch.pet', pet); t.mock.timers.tick(200); }
  assert.deepEqual(profiles.updates, []);
  assert.equal(own.of(profiles.own).look.pet, 'ghost', 'though it is seen at once');
  t.mock.timers.tick(600);
  await turn();
  assert.deepEqual(profiles.updates, [[1, 'ghost', '']]);
  own.dispose();
});

test('a profile that was changed elsewhere brings its settings along, and tells nobody again', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const profiles = new FakeProfiles(), settings = new Settings(new MemoryPrefs(), SCHEMA), own = new OwnProfile({ profiles, settings });
  await turn();
  profiles.own.look = { light: 'rose', pet: 'unicorn', picture: 'ZM' };
  profiles.emit('change');
  await turn();
  assert.deepEqual([settings.get('notch.pet'), settings.get('profile.picture')], ['unicorn', 'ZM']);
  t.mock.timers.tick(5000);
  await turn();
  assert.deepEqual(profiles.updates, []);
  own.dispose();
});

test('with only one profile the settings are nobody\'s business', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const profiles = Object.assign(new FakeProfiles(), { shared: false }), settings = new Settings(new MemoryPrefs(), SCHEMA), own = new OwnProfile({ profiles, settings });
  settings.set('notch.pet', 'dog');
  t.mock.timers.tick(5000);
  await turn();
  assert.deepEqual(profiles.updates, []);
  own.dispose();
});

// ---- On Firefox's profiles

function fakeFirefox({ has = 1 } = {}) {
  const prefs = new Map(), files = new Map(), shared = new Map(), calls = [];
  const profile = id => ({ id, name: `Profile ${id}`, path: `/p${id}`, hasCustomAvatar: false, rootDir: Promise.resolve({ id }), async setNameAsync(name) { this.name = name; }, async setAvatar() {} });
  let list = Array.from({ length: has }, (_, i) => profile(i + 1));
  const service = {
    isEnabled: true, currentProfile: list[0], groupToolkitProfile: { showProfileSelector: has > 1, rootDir: { path: '/p1', equals: other => other.id === 1 } },
    async init() {}, async getAllProfiles() { return [...list]; }, async getProfile(id) { return list.find(p => p.id === id); }, async getProfileCount() { return list.length; },
    async maybeSetupDataStore() { list = [profile(1)]; this.currentProfile = list[0]; },
    async createNewProfile(launch) { calls.push(['create', launch]); list.push(profile(list.length + 1)); return list.at(-1); },
    async deleteProfile(p) { if (p.runs) throw new Error('locked'); list = list.filter(x => x !== p); },
    async setDefaultProfileForGroup(p) { calls.push(['next', p.id]); },
    async setShowProfileSelectorWindow(on) { this.groupToolkitProfile.showProfileSelector = on; },
    async trackPref(name) { if (prefs.has(name)) shared.set(name, prefs.get(name)); else shared.delete(name); },
    async getAllDBPrefs() { return [...shared].map(([name, value]) => ({ name, value })); },
    launchInstance(p, urls) { calls.push(['open', p.id, urls.length]); },
  };
  const get = (name, otherwise) => { if (prefs.has(name)) return prefs.get(name); if (otherwise === undefined) throw new Error('no such pref'); return otherwise; };
  const Services = {
    obs: { all: [], addObserver(observer) { this.all.push(observer); }, removeObserver() {}, tell() { for (const o of this.all) o.observe(); } },
    prefs: {
      getBoolPref: get, getStringPref: get, setBoolPref: (name, value) => prefs.set(name, value), setStringPref: (name, value) => prefs.set(name, value), clearUserPref: name => prefs.delete(name),
      getBranch: root => ({ getChildList: () => [...prefs.keys()].filter(k => k.startsWith(root)).map(k => k.slice(root.length)), prefHasUserValue: () => true, getStringPref: name => String(prefs.get(root + name)) }),
    },
  };
  const IOUtils = { async readUTF8(path) { if (!files.has(path)) throw new Error('none'); return files.get(path); }, async writeUTF8(path, text) { files.set(path, (files.get(path) ?? '') + text); }, async exists() { return false; }, async remove() {} };
  const win = { ChromeUtils: { importESModule: () => ({ SelectableProfileService: service }) }, Services, IOUtils, PathUtils: { join: (...parts) => parts.join('/'), profileDir: '/p1' } };
  return { win, service, prefs, files, shared, calls, all: () => list };
}

test('there is one from the start, and Firefox makes no list before there is a second', async () => {
  const { win, all } = fakeFirefox({ has: 0 }), host = new FirefoxProfiles(win);
  assert.deepEqual((await host.read()).map(p => [p.id, p.name, p.current, p.known]), [[0, 'Personal', true, false]]);
  assert.equal(all().length, 0);
});

test('the second one makes the start ask, and has its settings before it first opens', async () => {
  const { win, files, shared, calls } = fakeFirefox({ has: 0 }), host = new FirefoxProfiles(win);
  const id = await host.create({ name: ' Sära ', look: { light: 'tide', pet: 'fox', picture: '' } });
  assert.deepEqual((await host.read()).map(p => [p.name, p.look.pet, p.current]), [['Personal', 'cat', true], ['Sära', 'fox', false]]);
  assert.ok(host.asks);
  assert.deepEqual(calls, [['create', false]], 'it is not opened by that');
  const lines = files.get(`/p${id}/prefs.js`);
  assert.match(lines, /user_pref\("vitre\.notch\.pet", "\\"fox\\""\);/);
  assert.match(lines, /user_pref\("vitre\.state\.welcomed", "true"\);/);
  assert.match(shared.get(`vitre.profiles.look.${id}`), /^[\x20-\x7e]+$/);
});

test('before there is a profile, whether the start asks is up to the list, and a change leaves it', async () => {
  const { win, service } = fakeFirefox({ has: 2 }), host = new FirefoxProfiles(win);
  service.currentProfile = null;
  assert.equal(host.asks, true);
  win.Services.obs.tell();
  assert.equal(service.groupToolkitProfile.showProfileSelector, true);
  await host.setAsks(false);
  assert.equal(host.asks, false);
});

test('settings are copied from the one in use, and from the file of another', async () => {
  const { win, prefs, files } = fakeFirefox({ has: 2 }), host = new FirefoxProfiles(win), look = { light: 'tide', pet: 'fox', picture: '' };
  prefs.set('vitre.appearance.accent', '"#ff9f0a"');
  files.set('/p2/prefs.js', '// a line\nuser_pref("vitre.appearance.accent", "\\"#30d158\\"");\nuser_pref("browser.x", true);\nuser_pref("vitre.no.such", "1");\n');
  const accent = async like => /accent", "\\"(#\w+)/.exec(files.get(`/p${await host.create({ name: 'New', look, like })}/prefs.js`))[1];
  assert.deepEqual([await accent(1), await accent(2)], ['#ff9f0a', '#30d158']);
});

test('one whose window is open is not deleted, and with the last but one the asking stops', async () => {
  const { win, all, prefs } = fakeFirefox({ has: 2 }), host = new FirefoxProfiles(win);
  await host.setAsks(true);
  all()[1].runs = true;
  await assert.rejects(host.remove(2), { reason: 'Close the window of Profile 2 first' });
  all()[1].runs = false;
  prefs.set('vitre.profiles.look.2', '{}');
  await host.remove(2);
  assert.deepEqual([all().length, host.asks, prefs.has('vitre.profiles.look.2')], [1, false, false]);
  await assert.rejects(host.remove(1), { reason: 'The last profile cannot be deleted' });
});
