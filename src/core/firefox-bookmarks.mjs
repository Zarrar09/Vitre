// The bookmarks of a Firefox profile as trees to add to Vitre's own (issue #277).

const PAGE = 1, FOLDER = 2, SEPARATOR = 3;   // as Firefox's store has them
const TAGS = 'tags________';
export const ROOTS = ['toolbar_____', 'menu________', 'unfiled_____', 'mobile______'];

const MOZILLA = /^https?:\/\/([\w-]+\.)*(mozilla\.org|firefox\.com)\//;

// What Firefox puts there itself, for a new profile.
const isGift = (row, inside) => (row.type === FOLDER ? /^(Mozilla )?Firefox$/i.test(row.title ?? '') && inside.length > 0 && inside.every(r => MOZILLA.test(r.url ?? ''))
  : row.title === 'Getting Started' && MOZILLA.test(row.url ?? ''));

// rows: [{ id, parent, type, guid, title, url, added }] in the order they have in their folder.
// known: addresses that are bookmarked here already.
// Returns [{ guid, children: [{ type, title, url, tags, dateAdded, children }] }] for the roots
// that have something new. A folder with nothing new in it is left out.
export function bookmarkTrees(rows, known = new Set()) {
  const inside = new Map();
  for (const row of rows) if (inside.has(row.parent)) inside.get(row.parent).push(row); else inside.set(row.parent, [row]);
  const childrenOf = row => inside.get(row?.id) ?? [];
  const rootOf = guid => rows.find(row => row.guid === guid);

  const tags = new Map();   // address -> its tags, each of which Firefox keeps as a folder
  for (const tag of childrenOf(rootOf(TAGS))) for (const { url } of childrenOf(tag)) tags.set(url, [...(tags.get(url) ?? []), tag.title]);

  const build = row => {
    const children = [];
    let found = false;
    for (const child of childrenOf(row)) {
      if (isGift(child, childrenOf(child))) continue;
      const common = { type: child.type, dateAdded: child.added };
      if (child.type === SEPARATOR) children.push(common);
      else if (child.type === FOLDER) {
        const deeper = build(child);
        if (deeper) children.push({ ...common, title: child.title ?? '', children: deeper });
        found ||= !!deeper;
      } else if (child.type === PAGE && child.url && !child.url.startsWith('place:') && !known.has(child.url)) {
        children.push({ ...common, title: child.title ?? '', url: child.url, ...(tags.has(child.url) ? { tags: tags.get(child.url) } : {}) });
        found = true;
      }
    }
    return found ? children : null;
  };
  return ROOTS.map(guid => ({ guid, children: build(rootOf(guid)) })).filter(tree => tree.children);
}

// Every address in such trees.
export const addressesIn = trees => trees.flatMap(({ url, children }) => (children ? addressesIn(children) : url ? [url] : []));
