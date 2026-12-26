// The camera, microphone and screen as the page of a tab uses them (issue #240). Firefox keeps
// what it knows of it on the tab's browser element and marks the tab when it changes.

const DEVICES = ['camera', 'microphone'];

// What TabInfo.sharing holds. Firefox's own mark goes while everything is switched off in a call
// that goes on, which is no reason to unload that call.
export function sharingOf(tab) {
  const state = tab.linkedBrowser?._sharingState?.webRTC;
  if (!state?.sharing) return '';
  const { STATE_CAPTURE_ENABLED } = tab.ownerDocument.defaultView.Ci.nsIMediaManagerService;
  const on = DEVICES.filter(device => state[device] === STATE_CAPTURE_ENABLED);
  // The screen says what of it is shown: Screen, Window or Browser, each also as Paused.
  if (state.screen && !state.screen.endsWith('Paused')) on.push('screen');
  return on.join(' ') || 'paused';
}

// Ends it, and takes back the leave to start again without asking.
export function stopSharing(tab) {
  tab.ownerDocument.defaultView.webrtcUI.clearPermissionsAndStopSharing([...DEVICES, 'screen'], tab.linkedBrowser);
}
