// Dev harness entry: a mock host with sample tabs, then the real Vitre mount.
import { createMockHost } from '../src/core/host.mjs';
import { mount } from '../src/vitre.mjs';
import { sampleSites, renderPage, faviconFor } from './pages.mjs';

const host = createMockHost({ storage: localStorage });
const page = document.getElementById('hx-page');
const urlbar = document.getElementById('hx-urlbar');

const show = () => {
  const tab = host.tabs.list().find(t => t.active);
  urlbar.textContent = tab ? tab.url : '';
  renderPage(page, tab);
};
host.tabs.on('activate', show);
host.tabs.on('close', show);

const sites = sampleSites();
sites.forEach((s, i) => host.tabs.open({ url: s.url, title: s.title, icon: faviconFor(s.url), background: i > 0, pinned: i < 3 }));
host.tabs.patch(host.tabs.list()[5].id, { audible: true });

let n = 0;
const vitre = mount({
  host,
  root: document.getElementById('vitre-root'),
  content: document.getElementById('hx-content'),
  actions: {
    newTab: ({ background = false } = {}) => {
      const s = sites[n++ % sites.length];
      const url = s.url.replace('://', `://${n}.`);
      host.tabs.open({ url, title: `${s.title} ${n}`, icon: faviconFor(url), background });
    },
  },
});
show();

// Exposed for debugging in the console.
globalThis.vitre = vitre;
