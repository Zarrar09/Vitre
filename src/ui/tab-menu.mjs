// What a right click on a tab offers, as groups of items for the menu (menu.mjs). An entry shows
// only where it does something for that tab, and where the host can do it.

import { isHomePage } from '../core/address.mjs';
import { usesOf } from '../core/in-use.mjs';
import { stopText } from './notch-in-use.mjs';

const INLINE = 2;    // more places to move to than these get a list of their own

// tab: a TabInfo. model, tabs, spaces, containers: the tab model, and the host's TabHost, SpaceHost
// and ContainerHost.
// actions: { splitWith(id), giveIcon() or null, unload(id), unloadOthers(id) }.
// more(items, label): opens the menu again in the same place, with these.
export function tabMenu(tab, { model, tabs, spaces = null, containers = null, actions, more }) {
  const { id } = tab;
  const others = model.list().filter(t => t.id !== id);
  const uses = usesOf(tab);
  return [
    [
      tabs.reload && { label: 'Reload', run: () => tabs.reload(id) },
      tabs.setMuted && (tab.audible || tab.muted) && { label: tab.muted ? 'Unmute' : 'Mute', run: () => tabs.setMuted(id, !tab.muted) },
      tabs.stopSharing && uses.length > 0 && { label: stopText(uses), run: () => tabs.stopSharing(id) },
      tabs.duplicate && { label: 'Duplicate', run: () => tabs.duplicate(id) },
      containerItem(tab, { tabs, containers, more }),
    ],
    [
      { label: tab.pinned ? 'Unpin tab' : 'Pin tab', run: () => tabs.pin(id, !tab.pinned) },
      tabs.setNotch && { label: tab.notch > 0 ? 'Take off the notch' : 'Pin to the notch', run: () => tabs.setNotch(id, !(tab.notch > 0)) },
      ...splitItems(tab, { model, tabs, actions }),
      ...moveItems([tab], { model, tabs, spaces, more }),
    ],
    [
      actions.giveIcon && { label: 'Icon for this site\u2026', run: actions.giveIcon },
      { label: 'Unload tab', disabled: tab.discarded, run: () => actions.unload(id) },
      { label: 'Unload other tabs', disabled: !others.some(t => !t.discarded && !t.active), run: () => actions.unloadOthers(id) },
    ],
    [
      { label: 'Close tab', run: () => tabs.close(id) },
      tabs.closeOthers && { label: 'Close other tabs', disabled: !others.some(t => !t.pinned), run: () => tabs.closeOthers(id) },
    ],
  ];
}

// Only a website has cookies to keep apart, and a home tab is about to have one.
function containerItem(tab, { tabs, containers, more }) {
  if (!containers || !tabs.openIn || !(/^https?:/.test(tab.url) || isHomePage(tab.url))) return null;
  const open = container => () => tabs.openIn(tab.id, container);
  const places = () => [
    ...containers.list.map(({ id, name, colour }) => ({ label: name, colour, disabled: id === tab.container?.id, run: open(id) })),
    'separator',
    tab.container && { label: 'No container', run: open(null) },
    { label: 'Manage containers\u2026', run: () => containers.manage() },
  ];
  return { label: 'Open in a container\u2026', run: () => more(places(), 'Open in a container') };
}

function splitItems(tab, { model, tabs, actions }) {
  if (!tabs.split) return [];
  if (tab.split) {
    return [
      { label: 'Take out of the split', run: () => tabs.leaveSplit(tab.id) },
      tabs.splitOf(tab.id).ids.length > 2 && { label: 'End the split', run: () => tabs.endSplit(tab.id) },
    ];
  }
  const front = model.active();
  if (!front || front.id === tab.id) return [{ label: 'Split with\u2026', run: () => actions.splitWith(tab.id) }];
  return [{ label: 'Open beside this page', run: () => tabs.split(front.id, tab.id) }];
}

// To another space, or to a window of its own, for one tab or all that are picked. A split goes
// there as a whole, and a window is not left with nothing in it.
export function moveItems(moving, { model, tabs, spaces, more }) {
  const [tab] = moving;
  const toSpace = space => { for (const t of moving) tabs.moveToSpace(t.id, space); };
  const places = !spaces || moving.some(t => t.pinned) ? [] : spaces.list.filter(s => s.id !== tab.space).map(s => ({ name: s.name, run: () => toSpace(s.id) }));
  if (tabs.moveToWindow && model.othersThan(tab.id).length) {
    places.push({ name: 'a new window', run: () => tabs.moveToWindow(tab.id) });
  }
  const move = moving.length > 1 ? `Move ${moving.length} tabs to` : tab.split ? 'Move the split to' : 'Move to';
  if (places.length <= INLINE) return places.map(({ name, run }) => ({ label: `${move} ${name}`, run }));
  const capital = name => name[0].toUpperCase() + name.slice(1);
  return [{ label: `${move}\u2026`, run: () => more(places.map(({ name, run }) => ({ label: capital(name), run })), move) }];
}
