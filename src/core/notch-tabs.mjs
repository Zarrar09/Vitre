// Tabs pinned to the notch (issue #115): the ones someone uses all the time, kept at the
// top of the notch's column, one press away in Ctrl+Tab and on Alt+1 to Alt+5. A tab's
// notch value is when it was pinned there (0 when it is not), so the order is the order
// they were pinned in, and the host keeps it through a restart.

export const NOTCH_KEYS = 5;   // Alt+1 to Alt+5

// The notch tabs, in the order they were pinned.
export function notchTabs(tabs) {
  return tabs.filter(t => t.notch > 0).sort((a, b) => a.notch - b.notch);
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

// What the notch's hover column shows, in its sections (issue #115):
//   pinned  tabs pinned to the notch, in pin order; one playing stays here, with its meter
//   tabs    the other tabs: Firefox's pinned first, then in order, at most max in all, always
//           with the current one
//   playing tabs that play sound, or played it and were paused (played: their ids, oldest
//           first), that are not pinned to the notch: the newest last
export function notchSections(tabs, { active = tabs.find(t => t.active) ?? null, max = 12, played = [] } = {}) {
  const pinned = notchTabs(tabs);
  const byId = new Map(tabs.map(t => [t.id, t]));
  const order = [...played, ...tabs.filter(t => t.audible && !played.includes(t.id)).map(t => t.id)];
  const playing = order.map(id => byId.get(id)).filter(t => t && !(t.notch > 0));
  const taken = new Set([...pinned, ...playing].map(t => t.id));
  const rest = [...tabs.filter(t => t.pinned), ...tabs.filter(t => !t.pinned)].filter(t => !taken.has(t.id));
  const room = Math.max(1, max - pinned.length - playing.length);
  const shown = rest.slice(0, room);
  if (active && !taken.has(active.id) && !shown.includes(active)) shown[shown.length - 1] = active;
  return { pinned, tabs: shown, playing };
}
