// Fake web pages for the harness. Bright, busy content so glass surfaces have something to blur.
const SITES = [
  ['Aurora Weather', 'weather.example', ['#ff7e5f', '#feb47b']],
  ['Northwind Docs', 'docs.northwind.example', ['#4568dc', '#b06ab3']],
  ['Pixel Gallery', 'gallery.example', ['#11998e', '#38ef7d']],
  ['Daily Ledger', 'news.example', ['#ee0979', '#ff6a00']],
  ['Code Harbor', 'code.example', ['#1f4037', '#99f2c8']],
  ['Sound Atlas', 'music.example', ['#8e2de2', '#4a00e0']],
  ['Trail Maps', 'maps.example', ['#f7971e', '#ffd200']],
  ['Recipe Box', 'food.example', ['#e96443', '#904e95']],
  ['Orbit Mail', 'mail.example', ['#0575e6', '#00f260']],
  ['Studio Notes', 'notes.example', ['#c33764', '#1d2671']],
  ['Market Watch', 'markets.example', ['#00c6ff', '#0072ff']],
  ['Film Club', 'films.example', ['#f953c6', '#b91d73']],
];

export function sampleSites() {
  return SITES.map(([title, host, colors]) => ({ title, url: `https://${host}/`, colors }));
}

export function colorsFor(url) {
  const hit = SITES.find(([, host]) => url.includes(host));
  if (hit) return hit[2];
  let h = 0;
  for (const c of url) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return [`hsl(${h % 360} 80% 60%)`, `hsl(${(h >> 8) % 360} 70% 45%)`];
}

export function faviconFor(url) {
  const [a, b] = colorsFor(url);
  const letter = (new URL(url).hostname[0] || '?').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#g)"/><text x="16" y="22" font-family="system-ui,sans-serif" font-size="17" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function renderPage(el, tab) {
  if (!tab) { el.innerHTML = ''; return; }
  const [a, b] = colorsFor(tab.url);
  const cards = Array.from({ length: 12 }, (_, i) =>
    `<div class="hx-card" style="background:linear-gradient(${i * 30}deg,${a},${b})"></div>`).join('');
  el.innerHTML = `
    <section class="hx-hero" style="background:linear-gradient(135deg,${a},${b})"><h1></h1></section>
    <div class="hx-text"><p>This is a stand in page for ${new URL(tab.url).hostname}. The dev harness renders fake content so
    the glass sidebar and the launcher can be tuned against something colourful.</p>
    <p>Press <b>Alt+Space</b> for the tab launcher, <b>Mod+B</b> to toggle the sidebar, or move the pointer to the left edge.</p></div>
    <div class="hx-grid">${cards}</div>`;
  el.querySelector('h1').textContent = tab.title;
}
