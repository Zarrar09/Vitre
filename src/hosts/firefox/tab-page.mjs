// Asks something that only a tab with a page can answer. Unloaded tabs have none, nor do those
// that are just being restored, and Firefox's getters throw for them instead of saying false
// (issue #201). For such a tab the answer is no.

export function pageSays(tab, question) {
  const page = tab.linkedBrowser;
  if (!page || tab.hasAttribute('pending')) return false;
  try {
    return !!question(page);
  } catch {
    return false;
  }
}
