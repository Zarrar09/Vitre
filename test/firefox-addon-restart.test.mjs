import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { restartAddon } from '../src/hosts/firefox/VitreAddonRestart.sys.mjs';

// What a system module of Firefox has as globals, as far as this one uses them.
function fakeFirefox() {
  const log = [], observers = new Set(), timers = [];
  Object.assign(globalThis, {
    Ci: { nsISupportsPRBool: 'bool', nsIAppStartup: { eAttemptQuit: 2, eRestart: 16 } },
    Cc: { '@mozilla.org/supports-PRBool;1': { createInstance: () => yesOrNo() } },
    ChromeUtils: { importESModule: () => ({ setTimeout: fn => timers.push(fn) }) },
    Services: {
      startup: { enterLastWindowClosingSurvivalArea: () => log.push('stays'), exitLastWindowClosingSurvivalArea: () => log.push('may end'), quit: flags => log.push(`quit ${flags}`) },
      obs: { addObserver: o => observers.add(o), removeObserver: o => observers.delete(o), notifyObservers: (...args) => { for (const o of [...observers]) o.observe(args[0], args[1], args[2]); } },
    },
  });
  const ask = how => { const stays = yesOrNo(); Services.obs.notifyObservers(stays, 'quit-application-requested', how); return stays.data; };
  return { log, observers, timers, ask };
}
const yesOrNo = () => ({ data: false, QueryInterface() { return this; } });
const slowAddon = () => { let done, fail; const reloaded = new Promise((y, n) => { done = y; fail = n; }); return { reload: () => reloaded, done, fail }; };

afterEach(() => { for (const name of ['Ci', 'Cc', 'ChromeUtils', 'Services']) delete globalThis[name]; });

test('Vitre outlives its last window until the add-on has started again', async () => {
  const ff = fakeFirefox(), addon = slowAddon(), restart = restartAddon(addon);
  assert.equal(ff.ask('lastwindow'), false, 'the window closes at once');
  assert.deepEqual(ff.log, ['stays']);
  addon.done(); await restart;
  assert.deepEqual(ff.log, ['stays', 'may end']);
  assert.equal(ff.observers.size, 0);
});

test('quitting meanwhile comes right after, and a restart stays a restart', async () => {
  for (const [how, flags] of [[null, 2], ['restart', 18]]) {
    const ff = fakeFirefox(), addon = slowAddon(), restart = restartAddon(addon);
    assert.equal(ff.ask(how), true, 'not yet');
    addon.done(); await restart;
    assert.deepEqual(ff.log, ['stays', 'may end', `quit ${flags}`]);
  }
});

test('nobody is kept waiting by an add-on that fails or never comes back', async () => {
  const failing = fakeFirefox(), addon = slowAddon(), restart = restartAddon(addon);
  failing.ask(null); addon.fail(new Error('no'));
  await assert.rejects(restart, /no/);
  assert.deepEqual(failing.log, ['stays', 'may end', 'quit 2']);

  const never = fakeFirefox(), waits = restartAddon(slowAddon());
  never.timers[0](); await waits;
  assert.deepEqual(never.log, ['stays', 'may end']);
});
