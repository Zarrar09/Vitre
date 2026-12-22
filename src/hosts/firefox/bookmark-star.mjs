// Firefox's star sits in the address bar, which Vitre keeps out of sight on pages. The
// sidebar's star stands in for it (issue #104): it follows Firefox's starred state, and
// Firefox's bookmark panel (Ctrl+D or the star) opens from it while the sidebar shows.
export function wireBookmarkStar(win) {
  const doc = win.document;
  const ui = win.BookmarkingUI;
  const ffStar = doc.getElementById('star-button');
  const sidebar = win.vitre?.sidebar;
  if (!ui || !ffStar || !sidebar?.starBtn) return;
  const sync = () => sidebar.setStarred(ffStar.hasAttribute('starred'));
  new win.MutationObserver(sync).observe(ffStar, { attributes: true, attributeFilter: ['starred'] });
  sync();
  const original = Object.getOwnPropertyDescriptor(ui, 'anchor');
  if (!original?.get || !original.configurable) return;
  Object.defineProperty(ui, 'anchor', {
    configurable: true,
    get() {
      const star = sidebar.starBtn;
      const shown = win.vitre.dock?.state !== 'hidden' && !star.hidden && star.getClientRects().length;
      return shown ? star : original.get.call(this);
    },
  });
}
