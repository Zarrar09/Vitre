// Which of the icons a Firefox profile holds go to which pages (issue #277).

const LARGEST_SHOWN = 64;   // pixels, as large as a site's icon is ever shown

// The smallest that is large enough, or else the largest.
const better = (a, b) => (a.width >= LARGEST_SHOWN && b.width >= LARGEST_SHOWN ? a.width < b.width : a.width > b.width);

function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

// urls: the pages. own: [{ page, id, width }], the icons that pages name. shared: [{ icon, id, width }],
// those at the top of a site (icon is its address), for pages without one of their own.
// Returns a map: page -> id of its icon.
export function iconsFor(urls, { own, shared }) {
  const choose = (rows, keyOf) => {
    const best = new Map();
    for (const row of rows) { const key = keyOf(row); if (!best.has(key) || better(row, best.get(key))) best.set(key, row); }
    return best;
  };
  const wanted = new Set(urls);
  const ofPage = choose(own.filter(row => wanted.has(row.page)), row => row.page), ofSite = choose(shared, row => hostOf(row.icon));
  const chosen = new Map();
  for (const url of wanted) {
    const icon = ofPage.get(url) ?? ofSite.get(hostOf(url));
    if (icon) chosen.set(url, icon.id);
  }
  return chosen;
}
