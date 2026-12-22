// The notch's two lists: the files downloaded last (issue #156) and the extensions (issue #159).
// Each is read when its card opens, and the files are watched only while it is open.
// Both take { close, changed, now }: close() folds the card, changed() says it needs new room.

import { icon } from './icon.mjs';
import { iconTile } from './site-icon.mjs';
import { listCard } from './list-card.mjs';
import { fileIcon, downloadLine } from '../core/downloads.mjs';
import { askWords } from '../core/extension-asks.mjs';

const FILES = 6;

// downloads: the host's DownloadHost. openAll(): goes to the downloads page.
export function downloadsCard({ downloads, openAll, now, close, changed }) {
  const card = listCard({ name: 'Downloads', glyph: 'download', empty: 'Files you download show up here.',
    more: { label: 'All', title: 'All downloads', run: () => { close(); openAll(); } } });
  const actionsOf = d => {
    if (d.state === 'running') return [{ icon: 'close', label: 'Cancel', run: () => downloads.cancel(d.id) }];
    if (d.state === 'done') return [{ icon: 'folder', label: 'Show in folder', run: () => { downloads.show(d.id); close(); } }];
    return d.canRetry ? [{ icon: 'reload', label: 'Try again', run: () => downloads.retry(d.id) }] : [];
  };
  let open = true, asked = 0;
  const load = async check => {
    const turn = ++asked;
    const files = await downloads.recent(FILES, { check });
    if (!open || turn !== asked) return;   // closed, or asked again since
    card.set(files.map(d => ({
      id: d.id, name: d.name, look: fileIcon(d.name), tile: () => icon(fileIcon(d.name)), line: downloadLine(d, now()), state: d.state,
      part: d.state === 'running' || d.state === 'paused' ? (d.total > 0 ? Math.min(1, d.loaded / d.total) : 0) : undefined,
      title: d.state === 'done' ? `Open ${d.name}` : d.name,
      run: d.state === 'done' ? () => { downloads.open(d.id); close(); } : null,
      actions: actionsOf(d),
    })));
    changed();
  };
  const off = downloads.on('list', () => load(false));
  load(true);   // whether each file is still there is looked up once
  return { el: card.el, width: card.width, update() {}, dispose() { open = false; off(); } };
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
