// What came in at a tab while nobody looked at it (issue #331). Mail and chats write how much is
// unread into their title, as "(3) Chat" or "Inbox (3) - someone@example.com".

const COUNTS = [/^\W*\((\d{1,4})\+?\)/, /\((\d{1,3}(?:[.,\u202f\u00a0]?\d{3})*)\+?\) - \S+@\S+/];

export function unreadIn(title = '') {
  for (const count of COUNTS) {
    const found = title.match(count);
    if (found) return Number(found[1].replace(/\D/g, ''));
  }
  return 0;
}

// Only what is more than there was when its tab was last in front counts as news.
export class TabNews {
  #seen = new Map();   // tab id -> how many were unread when it was looked at

  // tabs: TabInfo. Returns tab id -> how many are unread, for those with something new.
  among(tabs) {
    const news = new Map(), ids = new Set(tabs.map(t => t.id));
    for (const id of this.#seen.keys()) if (!ids.has(id)) this.#seen.delete(id);
    for (const { id, title, active } of tabs) {
      const unread = unreadIn(title), seen = active ? unread : Math.min(unread, this.#seen.get(id) ?? 0);
      this.#seen.set(id, seen);
      if (unread > seen) news.set(id, unread);
    }
    return news;
  }
}
