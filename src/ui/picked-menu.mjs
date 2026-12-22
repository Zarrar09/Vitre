// What a right click offers when several tabs are picked and the tab is one of them (issue #220):
// what makes sense for all of them, as groups of items for the menu, like tab-menu.mjs for one.

import { moveItems } from './tab-menu.mjs';

// The arguments are those of tabMenu. actions: { unload(...ids) }.
export function pickedMenu({ model, tabs, spaces = null, actions, more }) {
  const picked = model.picked(), ids = picked.map(t => t.id), all = `${ids.length} tabs`;
  const each = run => () => { for (const id of ids) run(id); };
  const loud = picked.filter(t => t.audible || t.muted), silent = loud.length > 0 && loud.every(t => t.muted);
  const pinned = picked.every(t => t.pinned);
  // Unpinned from the last, which keeps their order.
  const pin = () => { for (const id of pinned ? ids.toReversed() : ids) tabs.pin(id, !pinned); };
  return [
    [
      tabs.reload && { label: `Reload ${all}`, run: each(id => tabs.reload(id)) },
      tabs.setMuted && loud.length > 0 && { label: silent ? 'Unmute them' : 'Mute them', run: () => { for (const t of loud) tabs.setMuted(t.id, !silent); } },
    ],
    [
      { label: `${pinned ? 'Unpin' : 'Pin'} ${all}`, run: pin },
      sideBySide(picked, { model, tabs }),
      ...moveItems(picked, { model, tabs, spaces, more }),
    ],
    [{ label: `Unload ${all}`, disabled: picked.every(t => t.discarded), run: () => actions.unload(...ids) }],
    [
      { label: `Close ${all}`, run: () => tabs.closePicked() },
      tabs.closeOthers && { label: 'Close other tabs', disabled: !model.list().some(t => !t.picked && !t.pinned), run: () => tabs.closeOthers(ids[0]) },
    ],
  ];
}

// As many as the window has room for, and none that is in a split already.
function sideBySide(picked, { model, tabs }) {
  const front = model.active();
  if (!tabs.split || !front || picked.some(t => t.split) || picked.length > tabs.splitOf(front.id).most) return null;
  const others = picked.filter(t => t.id !== front.id);
  return { label: 'Open side by side', run: () => { for (const t of others) tabs.split(front.id, t.id); } };
}
