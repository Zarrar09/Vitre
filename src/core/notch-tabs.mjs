// Tabs pinned to the notch (issue #115): the ones someone uses all the time, kept at the
// top of the notch's column, one press away in Ctrl+Tab and on Alt+1 to Alt+5. A tab's
// notch value is when it was pinned there (0 when it is not), so the order is the order
// they were pinned in until someone moves one, and the host keeps it through a restart.

import { inUse } from './in-use.mjs';
import { isHeard } from './played-tabs.mjs';

export const NOTCH_KEYS = 5;   // Alt+1 to Alt+5

// The notch tabs, in the order they were pinned.
export function notchTabs(tabs) {
  return tabs.filter(t => t.notch > 0).sort((a, b) => a.notch - b.notch);
}

// A tab goes right before another notch tab, or with null after the last. The values are only
// handed on among them, as no two tabs may have the same one. Returns [id, value] for each tab
// that gets another. now: the value for a tab that had none.
export function movedInNotch(tabs, id, before, now) {
  const pinned = notchTabs(tabs), moving = tabs.find(t => t.id === id);
  if (!moving || before === id) return [];
  const values = pinned.map(t => t.notch), order = pinned.filter(t => t !== moving);
  if (!(moving.notch > 0)) values.push(now);
  const at = order.findIndex(t => t.id === before);
  order.splice(at < 0 ? order.length : at, 0, moving);
  return order.map((t, i) => [t.id, values[i], t.notch]).filter(([, value, was]) => value !== was).map(([tabId, value]) => [tabId, value]);
}

// Ctrl+Tab's order: the current tab, the one before it (so a quick press still goes back),
// then the notch tabs, then everything else by when it was last used.
export function switchOrder(mru, tabs = mru) {
  const notch = notchTabs(tabs).map(t => t.id);
  const ids = mru.map(t => t.id);
  const head = ids.slice(0, 2);
  const out = [...head, ...notch.filter(id => !head.includes(id))];
  for (const id of ids) if (!out.includes(id)) out.push(id);
  return out;
}

// What the notch's hover column shows of the tabs (issues #115 and #146). Only what someone put
// there, what plays and what uses the camera: every other tab is in the sidebar.
//   pinned   tabs pinned to the notch, in pin order, at most max; one playing stays here, with
//            its meter
//   using    tabs that use the camera, the microphone or the screen (issue #240), not pinned here
//   playing  tabs that play sound, or were paused here (played: their ids, oldest first), that are
//            in neither of those: the newest last
//   pinnable the current tab while it is a page that could be pinned, or null
export function notchSections(tabs, { active = tabs.find(t => t.active) ?? null, max = 12, played = [] } = {}) {
  const byId = new Map(tabs.map(t => [t.id, t]));
  const order = [...played, ...tabs.filter(t => isHeard(t) && !played.includes(t.id)).map(t => t.id)];
  const using = inUse(tabs).using.filter(t => !(t.notch > 0));
  const playing = order.map(id => byId.get(id)).filter(t => t && !(t.notch > 0) && !using.includes(t));
  const pinned = notchTabs(tabs).slice(0, Math.max(1, max - playing.length - using.length));
  const pinnable = active && !(active.notch > 0) && /^(https?|file):/.test(active.url) ? active : null;
  return { pinned, using, playing, pinnable };
}
