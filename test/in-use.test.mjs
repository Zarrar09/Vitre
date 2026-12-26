import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockTabs } from '../src/core/host.mjs';
import { inUse, lightsFor, usesOf, usesText } from '../src/core/in-use.mjs';
import { islandState } from '../src/core/island-state.mjs';
import { notchSections } from '../src/core/notch-tabs.mjs';
import { isProtected } from '../src/core/unload.mjs';
import { sharingOf, stopSharing } from '../src/hosts/firefox/sharing.mjs';

const tab = (id, sharing = '', extra = {}) => ({ id, url: `https://${id}.example/`, title: id, active: false, audible: false, muted: false, notch: 0, sharing, ...extra });

test('a tab uses what its page has switched on, in a fixed order', () => {
  assert.deepEqual(usesOf(tab('a', 'screen microphone')), ['microphone', 'screen']);
  assert.deepEqual(usesOf(tab('a')), []);
  assert.deepEqual(usesOf(tab('a', 'paused')), [], 'a call with all of them off');
  const { using, uses } = inUse([tab('a', 'microphone'), tab('b'), tab('c', 'camera')]);
  assert.deepEqual([using.map(t => t.id), uses], [['a', 'c'], ['camera', 'microphone']]);
});

test('one light stands for the camera and the microphone, as on a phone, and the screen has its own', () => {
  assert.deepEqual(lightsFor(['camera', 'microphone']), ['camera']);
  assert.deepEqual(lightsFor(['microphone']), ['microphone']);
  assert.deepEqual(lightsFor(['camera', 'microphone', 'screen']), ['camera', 'screen']);
  assert.equal(usesText(['camera', 'microphone', 'screen']), 'camera, microphone and screen');
  assert.equal(usesText(['screen']), 'screen');
});

test('the open notch lists a tab in use once, before what plays', () => {
  const tabs = [tab('call', 'camera', { audible: true }), tab('song', '', { audible: true }), tab('kept', 'microphone', { notch: 1 })];
  const { pinned, using, playing } = notchSections(tabs);
  assert.deepEqual([pinned, using, playing].map(list => list.map(t => t.id)), [['kept'], ['call'], ['song']]);
  assert.deepEqual(islandState({ tabs, hovered: true }).using.map(t => t.id), ['call']);
});

test('a call is not unloaded while it goes on, also with everything switched off', () => {
  assert.ok(isProtected(tab('a', 'camera')));
  assert.ok(isProtected(tab('a', 'paused')));
});

test('ending it is up to the host, and the tab says so', () => {
  const tabs = new MockTabs();
  const id = tabs.open({ url: 'https://call.example/' });
  tabs.patch(id, { sharing: 'camera microphone' });
  tabs.stopSharing(id);
  assert.equal(tabs.get(id).sharing, '');
});

test('Firefox tells of each device by itself, and of a call that has them off', () => {
  const calls = [];
  const win = { Ci: { nsIMediaManagerService: { STATE_CAPTURE_ENABLED: 1 } }, webrtcUI: { clearPermissionsAndStopSharing: (...args) => calls.push(args) } };
  const of = webRTC => ({ linkedBrowser: { _sharingState: { webRTC } }, ownerDocument: { defaultView: win } });
  assert.equal(sharingOf(of({ sharing: 'camera', camera: 1, microphone: 1 })), 'camera microphone');
  assert.equal(sharingOf(of({ sharing: 'camera', camera: 1, microphone: 2 })), 'camera', 'the microphone is off just now');
  assert.equal(sharingOf(of({ sharing: 'camera', camera: 2, microphone: 2, paused: true })), 'paused');
  assert.equal(sharingOf(of({ sharing: 'screen', camera: 0, microphone: 0, screen: 'Window' })), 'screen');
  assert.equal(sharingOf(of({ sharing: 'screen', camera: 0, microphone: 1, screen: 'ScreenPaused' })), 'microphone');
  assert.equal(sharingOf(of({})), '');
  assert.equal(sharingOf({ linkedBrowser: {} }), '');
  const call = of({ sharing: 'camera', camera: 1 });
  stopSharing(call);
  assert.deepEqual(calls, [[['camera', 'microphone', 'screen'], call.linkedBrowser]]);
});
