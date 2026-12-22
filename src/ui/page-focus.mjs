// Keys belong to the page whenever nothing of Vitre is there to take them. Each window gives the
// focus back to what had it, but that can be gone too: the split picker opened from the launcher
// closes after the launcher has. The keys then went nowhere (issue #201).
export function keysToPage(root, focusPage) {
  const doc = root.ownerDocument, win = doc.defaultView;
  const nobody = () => !doc.activeElement || doc.activeElement === doc.body || doc.activeElement === doc.documentElement;
  // A frame later, as the focus is on its way from one part to another until then.
  const left = e => { if (!e.relatedTarget) win.requestAnimationFrame(() => { if (nobody()) focusPage(); }); };
  root.addEventListener('focusout', left);
  return () => root.removeEventListener('focusout', left);
}
