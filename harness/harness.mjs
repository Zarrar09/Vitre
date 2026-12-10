// Dev harness entry. Later issues replace the static render below with the real Vitre mount.
import { sampleSites, renderPage } from './pages.mjs';

const page = document.getElementById('hx-page');
const urlbar = document.getElementById('hx-urlbar');
const first = sampleSites()[0];
renderPage(page, first);
urlbar.textContent = first.url;
