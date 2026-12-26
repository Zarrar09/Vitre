// The notch's two lists: the files downloaded last (issues #156, #363) and the extensions (issue #159).
// Each is read when its card opens, and the files are watched only while it is open.
// Both take { close, changed, now }: close() folds the card, changed() says it needs new room.

import { icon } from './icon.mjs';
import { iconTile } from './site-icon.mjs';
import { listCard } from './list-card.mjs';
import { DownloadRows } from './download-rows.mjs';
import { FileDrag } from './file-drag.mjs';
import { DownloadList } from '../core/library.mjs';
import { askWords } from '../core/extension-asks.mjs';

const FILES = 6;

// downloads: a DownloadHost. openAll(): goes to the downloads page.
export function downloadsCard({ downloads, openAll, now, close, changed }) {
  const card = listCard({ name: 'Downloads', glyph: 'download', empty: 'Files you download show up here.',
    more: { label: 'All', title: 'All downloads', run: () => { close(); openAll(); } } });
  const list = new DownloadList({ downloads, now, part: FILES }), rows = new DownloadRows({ downloads, now, leave: close, short: true });
  const draw = () => {
    const under = new Set(list.under), files = [...list.under, ...list.days.flatMap(day => day.items)];
    card.set(files.slice(0, FILES), d => rows.row(d, { landed: under.has(d) }));
  };
  const offs = [list.on('change', () => { draw(); changed(); }), list.on('move', draw)];
  new FileDrag(card.el, { take: (target, data) => {
    const file = card.itemAt(target);
    return file && downloads.drag(file.id, data) ? target.closest('.vt-list-row').querySelector('.vt-list-tile') : null;
  }, gone: close });
  list.search();
  return { el: card.el, width: card.width, update() {}, dispose() { for (const off of offs) off(); list.stop(); } };
}

// extensions: the host's ExtensionHost. asks: its ExtensionAskHost, or null: what one of them waits
// for comes first (issue #279). openAll(): goes to the extensions page.
export function extensionsCard({ extensions, asks = null, openAll, close, changed }) {
  const card = listCard({ name: 'Extensions', glyph: 'extensions', empty: 'Extensions you add show up here.',
    more: { label: 'Manage', title: 'Manage extensions', run: () => { close(); openAll(); } } });
  const tileOf = x => (x.icon ? iconTile({ icon: x.icon }) : icon('extensions'));
  const waiting = () => (asks?.list ?? []).map(ask => {
    const { name, line, button } = askWords(ask);
    return {
      id: ask.id, name, line, look: ask.icon, aside: button, state: 'asks', tile: () => tileOf(ask),
      run: () => { close(); asks.answer(ask.id); },
      actions: ask.kind === 'imported' ? [{ icon: 'close', label: 'Do not add', run: () => asks.refuse(ask.id) }] : [],
    };
  });
  const installed = () => extensions.list().map(x => ({
    id: x.id, name: x.name, look: x.icon, badge: x.badge, state: x.enabled ? '' : 'off',
    tile: () => tileOf(x),
    title: x.enabled ? x.name : `${x.name} has nothing to do on this page`,
    // The card stays under a popup, which hangs from the row; anything else is done here.
    run: x.enabled ? row => { if (extensions.run(x.id, row) === 'popup') row.blur(); else close(); } : null,
    actions: [
      x.hasPanel && { icon: 'sidePanel', label: 'Panel beside the page', run: () => { extensions.togglePanel(x.id); close(); } },
      x.hasOptions && { icon: 'gear', label: 'Options', run: () => { extensions.options(x.id); close(); } },
    ].filter(Boolean),
  }));
  const draw = () => card.set([...waiting(), ...installed()]);
  const off = asks?.on('change', () => { draw(); changed(); });
  draw();
  return { el: card.el, width: card.width, update() {}, dispose() { off?.(); } };
}
