// What the library shows (issue #158): the pages that were visited, the tabs that were closed and
// the files that were downloaded. The panel (library-panel.mjs) draws any; a view says what is in
// it. A view has:
//   id, name, glyph        and find, empty: the words in the search field and in an empty list
//   list                   what it holds (src/core/library.mjs)
//   row(item)              its row (row-list.mjs)
//   removing(item)         takes it off the list
//   menu(item)             what a right click on it offers
//   ofDay(day)             optional: a button beside a day, as { label, title, ask }
//   choices()              optional: what the panel's own menu offers
// ask: the answers to choose from before anything is done, as entries of a menu.
//   start(), stop()        optional: it came on screen, and went off it

import { icon } from './icon.mjs';
import { iconTile, siteIcon } from './site-icon.mjs';
import { shortAddress, siteOf } from '../core/address.mjs';
import { clockText, dayStart } from '../core/days.mjs';
import { fileIcon, downloadLine } from '../core/downloads.mjs';
import { HistoryList, ClosedTabList, DownloadList } from '../core/library.mjs';

const HOUR = 60 * 60 * 1000;

// The views of what the host has, by id. leave() closes the panel. seen(): the downloads were
// looked at. clearMore(): optional, the browser's own dialog for cookies and the rest.
export function libraryViews({ host, model, leave, seen, clearMore }) {
  const { history, closedTabs, downloads, now } = host, copy = text => host.copy?.(text);
  // A page opens in Vitre's home if that is in front, as from the address bar.
  const open = (url, { background = false } = {}) => {
    const home = background ? null : model.home();
    if (home) host.tabs.load(home.id, url);
    else host.tabs.open({ url, background });
  };
  return {
    ...(history?.visits ? { history: historyView({ history, now, open, copy, leave, clearMore }) } : {}),
    ...(closedTabs ? { closed: closedView({ closed: closedTabs, now, copy, leave }) } : {}),
    ...(downloads?.recent ? { downloads: downloadsView({ downloads, now, copy, leave, seen }) } : {}),
  };
}

const sure = (what, run) => [{ label: `Yes, clear ${what}`, run }, { label: 'No, keep it' }];

function historyView({ history, now, open, copy, leave, clearMore }) {
  const list = new HistoryList({ history, now });
  return {
    id: 'history', name: 'History', glyph: 'history', find: 'Search history', list,
    empty: history.kept ? 'Pages you visit show up here.' : 'This is a private window, which keeps no history.',
    row: item => {
      const { url, time } = item, short = shortAddress(url), name = item.title || short;
      return {
        look: siteIcon(item), tile: () => iconTile(item), name, line: item.title ? short : siteOf(url), aside: clockText(time), title: `${name}\n${url}`,
        run: () => { leave(); open(url); }, aux: () => open(url, { background: true }),
        actions: [{ icon: 'close', label: 'Remove from history', run: () => list.remove(item) }],
      };
    },
    removing: item => list.remove(item),
    menu: item => [
      { label: 'Open in a new tab', run: () => open(item.url, { background: true }) },
      { label: 'Copy address', run: () => copy(item.url) },
      'separator',
      { label: 'Remove from history', run: () => list.remove(item) },
      siteOf(item.url) ? { label: `Remove all of ${siteOf(item.url)}`, run: () => list.removeSite(item) } : null,
    ],
    ofDay: day => ({ label: 'Clear', title: `Clear ${day.label}`, ask: sure('this day', () => list.removeDay(day)) }),
    choices: history.kept && (() => [
      { label: 'Clear the last hour', run: () => list.removeSince(now() - HOUR) },
      { label: 'Clear today', run: () => list.removeSince(dayStart(now())) },
      { label: 'Clear all history…', ask: sure('all history', () => list.removeSince(0)) },
      ...(clearMore ? ['separator', { label: 'Cookies and other data…', run: clearMore }] : []),
    ]),
  };
}

function closedView({ closed, now, copy, leave }) {
  const list = new ClosedTabList({ closed, now });
  const reopen = ({ id }) => { leave(); closed.reopen(id); };
  const remove = item => ({ label: 'Remove from the list', run: () => list.remove(item) });
  return {
    id: 'closed', name: 'Closed tabs', glyph: 'undo', find: 'Search closed tabs', empty: 'Tabs you close show up here.', list,
    row: item => {
      const { pages, icon: src, time } = item, [{ url, title }] = pages, short = shortAddress(url), shown = { url, icon: src };
      return {
        look: siteIcon(shown), tile: () => iconTile(shown), name: title || short,
        line: pages.length > 1 ? `A window with ${pages.length} tabs` : title ? short : siteOf(url), aside: clockText(time),
        title: pages.map(page => page.title || shortAddress(page.url)).join('\n'),
        run: () => reopen(item), aux: () => closed.reopen(item.id),
        actions: [{ icon: 'close', ...remove(item) }],
      };
    },
    removing: item => list.remove(item),
    menu: item => [
      { label: item.pages.length > 1 ? 'Reopen the window' : 'Reopen', run: () => reopen(item) },
      item.pages.length > 1 ? null : { label: 'Copy address', run: () => copy(item.pages[0].url) },
      'separator',
      remove(item),
    ],
    choices: () => [{ label: 'Clear the list', run: () => list.clear() }],
    stop: () => list.stop(),
  };
}

function downloadsView({ downloads, now, copy, leave, seen }) {
  const list = new DownloadList({ downloads, now });
  const open = d => { leave(); downloads.open(d.id); };
  const remove = { icon: 'close', label: 'Remove from the list' };
  const actionsOf = d => {
    const taken = { ...remove, run: () => list.remove(d) };
    if (d.state === 'running') return [{ icon: 'close', label: 'Cancel', run: () => downloads.cancel(d.id) }];
    if (d.state === 'done') return [{ icon: 'folder', label: 'Show in folder', run: () => downloads.show(d.id) }, taken];
    return [d.canRetry ? { icon: 'reload', label: 'Try again', run: () => downloads.retry(d.id) } : null, taken].filter(Boolean);
  };
  return {
    id: 'downloads', name: 'Downloads', glyph: 'download', find: 'Search downloads', empty: 'Files you download show up here.', list,
    row: d => ({
      look: fileIcon(d.name), tile: () => icon(fileIcon(d.name)), name: d.name, line: downloadLine(d), state: d.state,
      aside: d.state === 'running' || d.state === 'paused' ? '' : clockText(d.time),
      part: d.state === 'running' || d.state === 'paused' ? (d.total > 0 ? Math.min(1, d.loaded / d.total) : 0) : undefined,
      title: d.state === 'done' ? `Open ${d.name}` : d.name,
      run: d.state === 'done' ? () => open(d) : null,
      actions: actionsOf(d),
    }),
    removing: d => (d.state === 'running' ? null : list.remove(d)),
    menu: d => [
      ...(d.state === 'done' ? [{ label: 'Open', run: () => open(d) }] : []),
      ...actionsOf(d).map(({ label, run }) => ({ label, run })),
      { label: 'Copy download link', run: () => copy(d.url) },
    ],
    choices: () => [
      { label: 'Open downloads folder', run: () => downloads.openFolder() },
      { label: 'Clear the list', run: () => list.clear() },
    ],
    start: seen,
    stop: () => { list.stop(); seen(); },   // what finished meanwhile was seen too
  };
}
