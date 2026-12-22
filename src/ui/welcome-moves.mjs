// The three things to know about how Vitre works (issue #205), and how the welcome sees that each
// was done. A move: { icon, title, about, keys, watch(done) }, where watch gives a function that
// stops watching.

import { comboFromEvent, comboKeys } from '../core/hotkeys.mjs';

const ADDRESS_KEYS = 'Mod+L';     // the browser's own

// done() when the sidebar comes, or with one that stays, when it is put away or back.
function watchSidebar(root, hides, done) {
  const observer = new root.ownerDocument.defaultView.MutationObserver(() => { if (!hides || root.dataset.vtSidebar !== 'hidden') done(); });
  observer.observe(root, { attributes: true, attributeFilter: ['data-vt-sidebar'] });
  return () => observer.disconnect();
}

function watchLauncher(root, done) {
  const heard = e => { if (e.detail.open) done(); };
  root.addEventListener('vitre-launcher', heard);
  return () => root.removeEventListener('vitre-launcher', heard);
}

// done() when the user goes to the address bar. Its focus says nothing: at home it is given that.
function watchAddress(bar, platform, done) {
  const win = bar.ownerDocument.defaultView;
  const onKey = e => { if (comboFromEvent(e, platform) === ADDRESS_KEYS) done(); };
  win.addEventListener('keydown', onKey, true);
  bar.addEventListener('pointerdown', done);
  return () => {
    win.removeEventListener('keydown', onKey, true);
    bar.removeEventListener('pointerdown', done);
  };
}

// root: Vitre's own element. addressBar: that of the browser, if any.
export function welcomeMoves({ root, settings, platform, addressBar = null }) {
  const keys = key => comboKeys(settings.get(key), platform);
  const hides = settings.get('sidebar.autoHide');
  const side = settings.get('sidebar.side');
  return [
    { icon: 'sidebar', title: 'Your tabs', keys: keys('hotkeys.sidebar'),
      about: hides ? `Rest the pointer at the ${side} edge, or press` : 'Put them away, and back, with',
      watch: done => watchSidebar(root, hides, done) },
    { icon: 'launcher', title: 'Jump to a tab', keys: keys('hotkeys.launcher'), about: 'All of them around your pointer',
      watch: done => watchLauncher(root, done) },
    addressBar && { icon: 'search', title: 'Go anywhere', keys: comboKeys(ADDRESS_KEYS, platform), about: 'An address or a search, from any page',
      watch: done => watchAddress(addressBar, platform, done) },
  ].filter(Boolean);
}
