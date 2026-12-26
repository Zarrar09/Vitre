// The keys of a split window (issue #49).

import { DIRECTIONS } from '../core/tiles.mjs';

const ARROWS = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };

// root: Vitre's layer, whose own lists use the arrows too. What stands beside the page and has no
// use for them says so with data-beside-page.
export function registerTileKeys({ hotkeys, settings, model, tabs, picker, root }) {
  const active = () => model.active();
  const split = () => (active()?.split ?? 0) > 0;
  const onPage = () => { const at = root.ownerDocument.activeElement; return !root.contains(at) || !!at.closest('[data-beside-page]'); };

  hotkeys.register('split', 'hotkeys.split', { onDown: () => {
    if (picker.isOpen) picker.close();
    else if (active()) picker.open(active().id);
  } });
  hotkeys.register('leaveSplit', 'hotkeys.leaveSplit', { when: split, onDown: () => tabs.leaveSplit(active().id) });
  hotkeys.register('nextTile', 'hotkeys.nextTile', { when: split, onDown: () => {
    const { ids } = tabs.splitOf(active().id);
    tabs.activate(ids[(ids.indexOf(active().id) + 1) % ids.length]);
  } });
  // Only in a split, so outside one Alt and an arrow still go back and forward.
  for (const direction of DIRECTIONS) {
    hotkeys.register(`moveTile-${direction}`, null, {
      combo: () => `${settings.get('tabs.tileMoveKeys')}+${ARROWS[direction]}`,
      when: () => split() && onPage(),
      onDown: () => tabs.moveTile(active().id, direction),
    });
  }
}
