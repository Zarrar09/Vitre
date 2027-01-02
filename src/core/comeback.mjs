// What was open when Vitre closed by accident, out of the session Firefox saved (issue #333), and
// that session again with some of it left out. The session is SessionStore's: windows with tabs, each
// with the pages it went through; the places in it count from one.

import { brief, HOME_NAME, isHomePage } from './address.mjs';

const SOON_MS = 10 * 60 * 1000;

// The page a saved tab was on.
export function pageOf({ entries, index = entries.length, image }) {
  const { url = 'about:blank', title } = entries[index - 1] ?? {};
  return { url, title: isHomePage(url) ? HOME_NAME : brief(title || url), icon: image || '' };
}

// [{ window, index, url, title, icon }], in the order they were in.
export const tabsOf = session => session.windows.flatMap(({ tabs }, window) => tabs.map((tab, index) => ({ window, index, ...pageOf(tab) })));

// True when it closed soon after it had come back from closing before: then something that was open
// may be the reason.
export function isAgain({ session: { recentCrashes, startTime, lastUpdate } = {} }) {
  return recentCrashes > 0 && lastUpdate - startTime < SOON_MS;
}

// kept: some of tabsOf(). What was in front still is, or what came before it.
export function onlyWith(session, kept) {
  const names = new Set(kept.map(({ window, index }) => `${window} ${index}`));
  const inFront = session.selectedWindow ?? 1, windows = [];
  let selectedWindow = 1;
  session.windows.forEach((win, w) => {
    const stays = win.tabs.map((_, i) => names.has(`${w} ${i}`)), tabs = win.tabs.filter((_, i) => stays[i]);
    if (!tabs.length) return;
    const before = stays.slice(0, (win.selected ?? 1) - 1).filter(Boolean).length;
    windows.push(withSplits({ ...win, tabs, selected: Math.min(before + 1, tabs.length) }));
    if (w < inFront) selectedWindow = windows.length;
  });
  return { ...session, windows, selectedWindow };
}

// A split is made again with the tabs it has left, and a tab that is left alone is like any other.
function withSplits({ splitViews, ...win }) {
  const left = id => win.tabs.filter(tab => tab.splitViewId === id).length;
  if (!splitViews?.length) return win;
  const tabs = win.tabs.map(({ splitViewId, ...tab }) => (left(splitViewId) > 1 ? { ...tab, splitViewId } : tab));
  return { ...win, tabs, splitViews: splitViews.map(split => ({ ...split, numberOfTabs: left(split.id) })).filter(split => split.numberOfTabs > 1) };
}
