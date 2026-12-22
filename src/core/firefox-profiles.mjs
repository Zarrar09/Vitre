// Which profiles a Firefox on this computer has, from its profiles.ini (issue #277).

// [{ section, ...its values }]
function sectionsOf(text) {
  const sections = [];
  for (const line of text.split(/\r?\n/)) {
    const head = /^\[(.+)\]\s*$/.exec(line), pair = /^([^=;#]+)=(.*)$/.exec(line);
    if (head) sections.push({ section: head[1] });
    else if (pair && sections.length) sections.at(-1)[pair[1].trim()] = pair[2].trim();
  }
  return sections;
}

// [{ name, path, relative, group }], the one Firefox starts with first. relative: path starts at
// the folder of the file. group: the store that lists the others made along with it, or null.
export function profilesIn(text) {
  const sections = sectionsOf(text);
  const started = new Set(sections.filter(s => /^Install/.test(s.section)).map(s => s.Default));
  const rank = p => (started.has(p.Path) ? 0 : p.Default === '1' ? 1 : 2);
  return sections.filter(s => /^Profile\d+$/.test(s.section) && s.Path).sort((a, b) => rank(a) - rank(b))
    .map(p => ({ name: p.Name || p.Path, path: p.Path, relative: p.IsRelative === '1', group: p.StoreID || null }));
}
