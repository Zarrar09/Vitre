// Fuzzy matching for the launcher search. Characters of the query must appear in order.
// Matches at word starts and runs of consecutive characters score higher.

const BOUNDARY = /[\s\-_./:]/;

export function fuzzyScore(query, text) {
  const q = query.toLowerCase().trim();
  if (!q) return { score: 0, indices: [] };
  const t = text.toLowerCase();
  // Exact substring is the strongest signal.
  const sub = t.indexOf(q);
  if (sub !== -1) {
    const atStart = sub === 0 || BOUNDARY.test(t[sub - 1]);
    return { score: 1000 - sub + (atStart ? 200 : 0) + q.length * 10, indices: range(sub, q.length) };
  }
  let score = 0, ti = 0, run = 0;
  const indices = [];
  for (const ch of q) {
    if (ch === ' ') continue;
    const found = t.indexOf(ch, ti);
    if (found === -1) return null;
    const wordStart = found === 0 || BOUNDARY.test(t[found - 1]);
    run = indices.length && found === indices.at(-1) + 1 ? run + 1 : 0;
    score += 10 + (wordStart ? 25 : 0) + run * 15 - Math.min(found - ti, 20);
    indices.push(found);
    ti = found + 1;
  }
  return { score, indices };
}

function range(start, n) { return Array.from({ length: n }, (_, i) => start + i); }

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

// Ranks tabs by the best of title and host. Ties keep the input order (most recently used).
export function rankTabs(query, tabs) {
  if (!query.trim()) return tabs.map(tab => ({ tab, score: 0, titleIndices: [] }));
  const out = [];
  tabs.forEach((tab, order) => {
    const a = fuzzyScore(query, tab.title || '');
    const b = fuzzyScore(query, hostOf(tab.url));
    const sa = a ? a.score : -Infinity, sb = b ? b.score * 0.8 : -Infinity;
    if (sa === -Infinity && sb === -Infinity) return;
    out.push({ tab, score: Math.max(sa, sb), titleIndices: a && sa >= sb ? a.indices : [], order });
  });
  out.sort((x, y) => y.score - x.score || x.order - y.order);
  return out;
}
