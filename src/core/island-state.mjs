// Which state the notch is in (issue #85): what matters most just now, by one list of rules. How
// each state looks is in src/ui/island-states.mjs.

import { notchSections } from './notch-tabs.mjs';

const MOST_TABS = 12;     // in the open column
const ROW = 42;           // of the open column, gap included
const AROUND = 96;        // what the column leaves free above and under it

// How many tabs fit in the open column beside its other items, in a window this tall.
export function tabsThatFit(tall, widgets) {
  const others = 3 + (widgets ? widgets + 0.5 : 0);
  return Math.max(3, Math.min(MOST_TABS, Math.floor((tall - AROUND) / ROW - others)));
}

// fresh: a file finished downloading and was not looked at yet.
// note: what is shown for a moment, or null: { kind: 'saved' } for a page that was bookmarked,
// { kind: 'zoom', percent } for one that was zoomed, { kind: 'opened', ids } for tabs that were
// opened behind the page.
// activity: a running tool from NotchTools.activity(), or null.
// played: ids of tabs that played sound and still have the page that did, oldest first, so
// a paused tab keeps its place in the playing section and can be played again (issue #115).
export function islandState({ tabs, download = null, note = null, mode = 'all', hovered = false, activity = null, fresh = false, widgets = [], maxTabs = MOST_TABS, played = [] }) {
  if (mode === 'line') return { kind: 'rest' };
  const active = tabs.find(t => t.active) ?? null;
  // A muted tab is as good as paused: the island shows only what can be heard.
  const audible = tabs.filter(t => t.audible && !t.muted);
  const playing = (audible.includes(active) ? active : audible[audible.length - 1]) ?? null;
  // Before the column: a finished timer is dismissed with a click, and the column opening under
  // the pointer used to take that click away (issue #130).
  if (activity?.kind === 'alarm') return { kind: 'alarm', length: activity.length ?? 0 };
  // The same goes for the zoom, whose click goes back to the usual size, and for a new tab, whose
  // click goes there.
  if (note?.kind === 'zoom') return note;
  if (note?.kind === 'opened') {
    const behind = note.ids.map(id => tabs.find(t => t.id === id)).filter(t => t && !t.active);
    if (behind.length) return { kind: 'opened', tab: behind.at(-1), count: behind.length };
    note = null;
  }
  if (hovered && mode === 'all') return { kind: 'peek', ...notchSections(tabs, { active, max: maxTabs, played }), activeId: active?.id ?? null, widgets };
  if (note) return note;
  if (download?.active > 0) return { kind: 'download', progress: download.progress };
  if (activity?.kind === 'timer') return { kind: 'timer', remaining: activity.remaining, length: activity.length };
  if (activity?.kind === 'stopwatch') return { kind: 'stopwatch', elapsed: activity.elapsed };
  if (playing) return { kind: 'playing', playing, count: audible.length, fresh };
  if (fresh) return { kind: 'done' };
  if (active?.loading) return { kind: 'loading' };
  return { kind: 'rest' };
}
